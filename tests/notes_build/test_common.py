"""Front matter and course name lookup of a document."""

from pathlib import Path

import pytest

from notes_build import common, site_data
from notes_build.common import BuildError, Doc, read_front_matter


@pytest.mark.parametrize("body", ["---\n\n---\n", "---\n# a comment\n---\n"])
def test_front_matter_without_fields_is_empty(tmp_path: Path, body: str):
    path = tmp_path / "a.md"
    path.write_text(body, encoding="utf-8")
    assert read_front_matter(path) == {}


@pytest.mark.parametrize("value", ["[]", "false", "0", '"text"', "[a, b]"])
def test_front_matter_that_is_not_a_mapping_is_an_error(tmp_path: Path, value: str):
    path = tmp_path / "a.md"
    path.write_text(f"---\n{value}\n---\n", encoding="utf-8")
    with pytest.raises(BuildError, match="list of"):
        read_front_matter(path)


def test_missing_catalog_course_name_raises_build_error(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setattr(common, "NAMES", {})
    doc = Doc(path=tmp_path / "note.md", kind="notes", course="algebra", week_id="01", meta={}, src=tmp_path)
    with pytest.raises(BuildError, match=r"algebra.*course-names\.json"):
        common.run_pandoc(doc, "html", tmp_path / "out.html", [])
    with pytest.raises(BuildError, match=r"course-names\.json"):
        site_data.course_config()


@pytest.mark.parametrize("kind", [common.EXTRA_SCOPE, "legal"])
def test_extra_and_legal_docs_do_not_require_course_names_entry(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, kind: str
):
    monkeypatch.setattr(common, "NAMES", {})
    captured: list[list[str]] = []

    class Done:
        returncode = 0
        stderr = ""

    monkeypatch.setattr(common.subprocess, "run", lambda cmd, **_kwargs: captured.append(cmd) or Done())
    doc = Doc(path=tmp_path / "doc.md", kind=kind, course="unlisted", week_id="01", meta={}, src=tmp_path)
    common.run_pandoc(doc, "html", tmp_path / "out.html", [])
    assert captured and not any(arg.startswith("course_name=") for arg in captured[0])


def test_reclassified_extra_note_under_extra_dir_does_not_require_course_names_entry(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
):
    """The linter replaces kind='extra' with kind='notes' to collect labels; extra courses stay exempt."""
    monkeypatch.setattr(common, "NAMES", {})
    monkeypatch.setattr(common, "updated_date", lambda _path: None)
    captured: list[list[str]] = []

    class Done:
        returncode = 0
        stderr = ""

    monkeypatch.setattr(common.subprocess, "run", lambda cmd, **_kwargs: captured.append(cmd) or Done())
    extra_path = tmp_path / common.EXTRA_SCOPE / "vvpi" / "01_extra.md"
    doc = Doc(path=extra_path, kind="notes", course="vvpi", week_id="01_extra", meta={}, src=tmp_path)
    common.run_pandoc(doc, "html", tmp_path / "out.html", [])
    assert captured and not any(arg.startswith("course_name=") for arg in captured[0])
