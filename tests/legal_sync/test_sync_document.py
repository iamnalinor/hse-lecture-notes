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

    def fetch(self, url: str) -> bytes:
        if url.endswith(".docx"):
            return make_docx(
                paragraph(self.text, extra=DRAWING), rels_xml=IMAGE_REL, media={"image1.png": PNG}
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
    with pytest.raises(OSError, match="disk full"):
        sync(lock)
    assert (tmp_path / "rules.md").read_bytes() == before
    assert not list(tmp_path.rglob("*.tmp"))
    assert (tmp_path / "assets" / "rules" / PNG_NAME).read_bytes() == PNG


def test_ambiguous_appendix_number_is_an_error() -> None:
    links = [AppendixLink(1, f"Приложение 1. {name}", f"https://www.hse.ru/data/{name}") for name in "аб"]
    page = HsePageInfo(url=ENTRY["url"], official_title="", download_url="", appendices=links)
    with pytest.raises(ValueError, match="Appendix 1 is listed 2 times"):
        sync_legal._select_included_appendices(page, [1])
