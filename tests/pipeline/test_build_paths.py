import json
import shutil
from argparse import Namespace
from pathlib import Path

from build import build_all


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
