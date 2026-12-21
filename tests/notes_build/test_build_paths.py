import json
import shutil
from argparse import Namespace
from pathlib import Path

import pytest

from build import build_all, select_targets
from notes_build import common


def test_build_output_defaults(tmp_path: Path) -> None:
    assert common.BuildPaths.from_dirs(common.CONTENT).out == common.ROOT / "build"
    assert common.BuildPaths.from_dirs(tmp_path).out == tmp_path / "build"
    assert common.BuildPaths.from_dirs(common.CONTENT, tmp_path).out == tmp_path


def test_select_targets_accepts_source_repo_cwd_and_absolute_globs(
    demo: Path, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    src = tmp_path / "content"
    demo.rename(src)
    monkeypatch.chdir(tmp_path.parent)
    monkeypatch.setattr("build.ROOT", tmp_path)
    docs = common.discover(src)
    glob = "notes/algebra/01_*.md"
    for pattern in (glob, f"content/{glob}", f"{tmp_path.name}/content/{glob}", str(src / glob)):
        assert [doc.rel for doc in select_targets(docs, [pattern], src)] == [
            "notes/algebra/01_sep03_matrices.md"
        ]


def test_select_targets_accepts_source_glob_from_nested_cwd(demo: Path, monkeypatch: pytest.MonkeyPatch):
    monkeypatch.chdir(demo / "notes")
    docs = common.discover(demo)
    targets = select_targets(docs, ["notes/algebra/01_*.md"], demo)
    assert [doc.rel for doc in targets] == ["notes/algebra/01_sep03_matrices.md"]


def test_build_all_uses_its_own_source_and_output(demo: Path, tmp_path: Path) -> None:
    other = tmp_path / "other source & copy"
    shutil.copytree(demo, other)
    lecture = "notes/algebra/02_sep09_gauss.md"
    note = other / lecture
    title = "Метод исключения"
    note.write_text(
        note.read_text(encoding="utf-8").replace("title: Метод Гаусса", f"title: {title}"), encoding="utf-8"
    )
    custom_out = tmp_path / "custom output & review"

    # The second build is complete, so site-wide data is written from its own source.
    for src, out, only in ((demo, None, [lecture]), (other, custom_out, None)):
        failures: list[str] = []
        args = Namespace(src=src, out=out, only=only, jobs=2, no_pdf=True, no_html=False)
        assert build_all(args, failures) == []
        assert failures == []

    for out, expected_title in ((demo / "build", "Метод Гаусса"), (custom_out, title)):
        index = json.loads((out / "index.json").read_text(encoding="utf-8"))
        assert index["lectures"]["algebra"][1]["file"] == lecture
        assert index["lectures"]["algebra"][1]["title"] == expected_title
        page = out / "site-data" / "algebra" / "02_sep09_gauss"
        assert f"<title>{expected_title}</title>" in (page / "index.html").read_text(encoding="utf-8")
    assert not (demo / "build" / "site-data" / "courses.json").exists()
    assert not (demo / "build" / "site-data" / "algebra" / "01_sep03_matrices").exists()

    site = custom_out / "site-data"
    courses = json.loads((site / "courses.json").read_text(encoding="utf-8"))
    assert courses["lectures"]["algebra"][1]["title"] == title
    assert courses["preps"]["algebra"][0]["cheatsheets"]
    assert courses["programs"] == ["algebra"]
    assert not (other / "build").exists()


def test_extra_notes_are_searchable_but_stay_out_of_the_catalog(demo: Path, tmp_path: Path) -> None:
    src = tmp_path / "src"
    shutil.copytree(demo, src)
    note = src / "extra" / "vvpi" / "04_dec16_seminar.md"
    note.parent.mkdir(parents=True)
    note.write_text(
        "---\ncourse: vvpi\ncourse_name: Введение в программную инженерию\nlecture: 4\n"
        "date: 2026-12-16\ntitle: Семь красных линий\n---\n\n"
        "# Контекст\n\n::: {.remark #rem:lec04:lines}\nЛиния не обязана быть прямой.\n:::\n\n"
        "См. [-@rem:lec04:lines].\n",
        encoding="utf-8",
    )
    out = tmp_path / "out"
    failures: list[str] = []
    args = Namespace(src=src, out=out, only=None, jobs=2, no_pdf=True, no_html=False)
    assert build_all(args, failures) == []
    assert failures == []

    site = out / "site-data"
    page = site / "extra" / "vvpi" / "04_dec16_seminar"
    meta = json.loads((page / "meta.json").read_text(encoding="utf-8"))
    assert (meta["kind"], meta["course_name"], meta["lecture"]) == (
        "extra",
        "Введение в программную инженерию",
        4,
    )
    assert 'href="#rem:lec04:lines"' in (page / "fragment.html").read_text(encoding="utf-8")
    for listing in ("courses.json", "index.json"):
        assert "vvpi" not in (site / listing).read_text(encoding="utf-8"), listing
    search = json.loads((site / "search.json").read_text(encoding="utf-8"))
    found = [e for e in search if e["doc"] == "04_dec16_seminar"]
    assert found
    assert {(e["course"], e["course_name"]) for e in found} == {
        ("extra/vvpi", "Введение в программную инженерию")
    }
