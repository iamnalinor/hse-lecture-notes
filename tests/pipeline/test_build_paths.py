"""Две сборки с разными исходниками и выходами в одном процессе."""

from __future__ import annotations

import json
import shutil
import sys
from argparse import Namespace
from pathlib import Path

from pipeline.support import ROOT

sys.path.insert(0, str(ROOT / "scripts"))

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

    for src, out in ((demo, None), (other, custom_out)):
        failures: list[str] = []
        args = Namespace(src=src, out=out, only=[lecture], jobs=2, no_pdf=True, no_html=False)
        assert build_all(args, failures) == []
        assert failures == []

    for out, expected_title in ((demo / "build", "Метод Гаусса"), (custom_out, title)):
        index = json.loads((out / "index.json").read_text(encoding="utf-8"))
        assert index["lectures"]["algebra"][1]["file"] == lecture
        assert index["lectures"]["algebra"][1]["title"] == expected_title
        page = out / "site-data" / "algebra" / "02_sep09_gauss"
        assert f"<title>{expected_title}</title>" in (page / "index.html").read_text(encoding="utf-8")
        assert not (out / "site-data" / "courses.json").exists()
        assert not (out / "site-data" / "algebra" / "01_sep03_matrices").exists()
    assert not (other / "build").exists()
