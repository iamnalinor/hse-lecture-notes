"""One document on disk: its status, its images and an interrupted write."""

from __future__ import annotations

from pathlib import Path

import pytest

import sync_legal
from legal_sync.hse_page import AppendixLink, HsePageInfo
from tests.legal_sync.docx import make_docx, paragraph
from tests.legal_sync.test_docx_conversion import DRAWING, IMAGE_REL, PNG, PNG_NAME

ENTRY = {
    "slug": "rules",
    "short_title": "Правила",
    "group": "study",
    "url": "https://www.hse.ru/docs/1.html",
}


class Site:
    """A page and its DOCX that a test can change between syncs."""

    def __init__(self) -> None:
        self.status_line = ""
        self.text = "1. Первый пункт."
        self.drawing = DRAWING

    def fetch(self, url: str) -> bytes:
        if url.endswith(".docx"):
            return make_docx(
                paragraph(self.text, extra=self.drawing), rels_xml=IMAGE_REL, media={"image1.png": PNG}
            )
        link = '<a href="/data/xf/1/doc.docx">Скачать</a>'
        return f"<html><body><h1>Правила</h1><p>{self.status_line}</p>{link}</body></html>".encode()


@pytest.fixture
def site(tmp_path: Path, monkeypatch) -> Site:
    source = Site()
    monkeypatch.setattr(sync_legal, "fetch_bytes", source.fetch)
    monkeypatch.setattr(sync_legal, "LEGAL_DIR", tmp_path)
    monkeypatch.setattr(sync_legal, "ASSETS_DIR", tmp_path / "assets")
    return source


def sync(lock):
    return sync_legal.sync_one(ENTRY, lock, update=True, force=False)


def test_unknown_status_keeps_the_known_one(site: Site) -> None:
    lock, _ = sync(None)
    assert lock["status"] == "active"

    site.status_line = "Утратили силу"
    lock, change = sync(lock)
    assert lock["status"] == "expired"
    assert change is not None and change.reason == "status changed to expired"

    site.status_line = ""
    assert sync(lock) == (lock, None)

    site.status_line = "Действует"
    lock, _ = sync(lock)
    assert lock["status"] == "active"


@pytest.mark.parametrize("damage", ["missing", "changed", "extra"])
def test_damaged_images_are_restored(site: Site, tmp_path: Path, damage: str) -> None:
    lock, _ = sync(None)
    image = tmp_path / "assets" / "rules" / PNG_NAME
    assert image.read_bytes() == PNG
    assert sync(lock) == (lock, None)

    if damage == "missing":
        image.unlink()
    elif damage == "changed":
        image.write_bytes(PNG[:-1])
    else:
        image.with_name("000000000000.png").write_bytes(PNG)
    _, change = sync(lock)
    assert change is not None and change.reason == "generated assets changed"
    assert [path.name for path in image.parent.iterdir()] == [PNG_NAME]
    assert image.read_bytes() == PNG


def test_interrupted_write_keeps_the_old_document(site: Site, tmp_path: Path, monkeypatch) -> None:
    lock, _ = sync(None)
    before = (tmp_path / "rules.md").read_bytes()
    site.text = "1. Новый пункт."
    replace = Path.replace

    def fail_on_markdown(self: Path, target: Path):
        if Path(target).suffix == ".md":
            raise OSError("disk full")
        return replace(self, target)

    monkeypatch.setattr(Path, "replace", fail_on_markdown)
    with pytest.raises(sync_legal.DocumentWriteError, match="disk full"):
        sync(lock)
    assert (tmp_path / "rules.md").read_bytes() == before
    assert not list(tmp_path.rglob("*.tmp"))
    assert (tmp_path / "assets" / "rules" / PNG_NAME).read_bytes() == PNG


def test_ambiguous_appendix_number_is_an_error() -> None:
    links = [AppendixLink(1, f"Приложение 1. {name}", f"https://www.hse.ru/data/{name}") for name in "аб"]
    page = HsePageInfo(url=ENTRY["url"], official_title="", download_url="", appendices=links)
    with pytest.raises(ValueError, match="Appendix 1 is listed 2 times"):
        sync_legal._select_included_appendices(page, [1])


def test_check_update_check_agree_when_only_the_converter_changed(site, tmp_path, monkeypatch):
    lock, _ = sync(None)
    monkeypatch.setattr(sync_legal, "_generator_hash", lambda _: "updated")
    monkeypatch.setattr(sync_legal, "load_manifest", lambda: {"documents": [ENTRY]})
    records = {"documents": {"rules": lock}}
    monkeypatch.setattr(sync_legal, "load_lock", lambda: records)

    def unexpected_write(*args):
        pytest.fail("rewrote unchanged document")

    monkeypatch.setattr(sync_legal, "_write_document", unexpected_write)
    monkeypatch.setattr(sync_legal, "save_lock", unexpected_write)
    for mode in ["--check", "--update", "--check"]:
        monkeypatch.setattr(sync_legal.sys, "argv", ["sync_legal.py", mode])
        assert sync_legal.main() == 0
        assert records["documents"]["rules"] == lock


def test_failed_lock_replacement_keeps_the_previous_json(tmp_path, monkeypatch):
    path = tmp_path / "lock.json"
    previous = {"documents": {"rules": {}}}
    sync_legal.save_lock(previous, path)

    def fail(self, target):
        raise OSError("disk full")

    monkeypatch.setattr(Path, "replace", fail)
    with pytest.raises(OSError, match="disk full"):
        sync_legal.save_lock({"documents": {}}, path)
    assert sync_legal.load_lock(path) == previous
    assert not list(tmp_path.glob("*.tmp"))


@pytest.mark.parametrize("mode", ["--check", "--update"])
def test_a_document_that_loses_text_keeps_its_files_and_lock(site, tmp_path, monkeypatch, capsys, mode):
    lock, _ = sync(None)
    before = {path: path.read_bytes() for path in tmp_path.rglob("*") if path.is_file()}
    records = {"documents": {"rules": lock}}
    monkeypatch.setattr(sync_legal, "load_manifest", lambda: {"documents": [ENTRY]})
    monkeypatch.setattr(sync_legal, "load_lock", lambda: records)
    monkeypatch.setattr(sync_legal, "verify_word_fidelity", lambda *_args, **_kwargs: [("пункт", 1)])
    failed = tmp_path.parent / f"{tmp_path.name}-failed.txt"
    monkeypatch.setattr(sync_legal.sys, "argv", ["sync_legal.py", mode, "--failed", str(failed)])
    site.text = "1. Новый пункт."
    assert sync_legal.main() == 1
    assert failed.read_text() == "rules\n"
    assert "word-fidelity check failed" in capsys.readouterr().err
    assert {path: path.read_bytes() for path in tmp_path.rglob("*") if path.is_file()} == before
    assert records["documents"]["rules"] == lock


def test_a_document_of_requisites_alone_is_an_error(site):
    site.text = "УТВЕРЖДЕНО приказом НИУ ВШЭ от 12.02.2025 № 1"
    site.drawing = ""
    with pytest.raises(RuntimeError, match="no text besides"):
        sync(None)


def test_an_image_problem_is_found_before_the_write(site, tmp_path, monkeypatch):
    lock, _ = sync(None)
    before = (tmp_path / "rules.md").read_bytes()
    site.text = "1. Новый пункт."
    build = sync_legal.build_legal_markdown
    monkeypatch.setattr(
        sync_legal, "build_legal_markdown", lambda *args: build(*args).replace(PNG_NAME, "lost.png")
    )
    with pytest.raises(RuntimeError, match=r"missing image assets/rules/lost\.png"):
        sync(lock)
    assert (tmp_path / "rules.md").read_bytes() == before


def test_failed_write_stops_the_sync_without_a_report(site, tmp_path, monkeypatch):
    lock, _ = sync(None)
    monkeypatch.setattr(sync_legal, "load_manifest", lambda: {"documents": [ENTRY]})
    monkeypatch.setattr(sync_legal, "load_lock", lambda: {"documents": {"rules": lock}})

    def fail(*_args):
        raise OSError("disk full")

    monkeypatch.setattr(sync_legal, "_write_document", fail)
    report = tmp_path / "report.md"
    monkeypatch.setattr(sync_legal.sys, "argv", ["sync_legal.py", "--update", "--report", str(report)])
    site.text = "1. Новый пункт."
    with pytest.raises(sync_legal.DocumentWriteError):
        sync_legal.main()
    assert not report.exists()


@pytest.mark.parametrize("update", [True, False])
def test_a_document_that_the_lock_calls_current_is_converted(site, monkeypatch, update):
    lock, _ = sync(None)
    assert sync_legal.sync_one(ENTRY, lock, update=update, force=False) == (lock, None)
    monkeypatch.setattr(sync_legal, "verify_word_fidelity", lambda *_args, **_kwargs: [("пункт", 1)])
    with pytest.raises(RuntimeError, match="word-fidelity"):
        sync_legal.sync_one(ENTRY, lock, update=update, force=False)


def test_an_anchor_conflict_stops_only_its_own_document(site, tmp_path, monkeypatch, capsys):
    """Appendix 1 is both inside the main file and a file of its own."""
    entries = [
        {**ENTRY, "include_appendices": [1]},
        {**ENTRY, "slug": "other", "url": f"{ENTRY['url']}?other"},
    ]
    main = {"rules": "1. Первый пункт.", "other": "1. Первый пункт."}

    def fetch(url: str) -> bytes:
        if url.endswith("appendix.docx"):
            return make_docx(paragraph("1. Пункт приложения."))
        if url.endswith(".docx"):
            slug = "other" if "other" in url else "rules"
            return make_docx("".join(map(paragraph, main[slug].splitlines())))
        slug = "other" if "other" in url else "rules"
        links = f'<a href="/data/{slug}.docx">Скачать</a><p>Приложения к документу</p>'
        links += '<p><a href="/data/appendix.docx">Приложение 1. Форма</a></p>'
        return f"<html><body><h1>Правила</h1>{links}</body></html>".encode()

    monkeypatch.setattr(sync_legal, "fetch_bytes", fetch)
    monkeypatch.setattr(sync_legal, "load_manifest", lambda: {"documents": entries})
    records: dict = {"documents": {}}
    monkeypatch.setattr(sync_legal, "load_lock", lambda: records)
    monkeypatch.setattr(sync_legal, "save_lock", lambda _: None)
    monkeypatch.setattr(sync_legal.sys, "argv", ["sync_legal.py", "--update"])
    assert sync_legal.main() == 0
    old_text, old_record = (tmp_path / "rules.md").read_bytes(), records["documents"]["rules"]

    main["rules"] += "\nПриложение 1\n1. Встроенный пункт."
    main["other"] = "1. Новый пункт."
    assert sync_legal.main() == 1
    assert "ERROR   rules: duplicate anchor #app_1" in capsys.readouterr().err
    assert (tmp_path / "rules.md").read_bytes() == old_text
    assert records["documents"]["rules"] == old_record
    assert "Новый пункт" in (tmp_path / "other.md").read_text(encoding="utf-8")
