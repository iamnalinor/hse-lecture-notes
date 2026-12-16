import json
import subprocess
from pathlib import Path
from types import SimpleNamespace

import pytest

import build
from notes_build.common import BuildPaths

OVERFULL_LOG = "Overfull \\hbox (5.71217pt too wide) in paragraph at lines 97--98\n"


@pytest.fixture()
def fake_tex(monkeypatch: pytest.MonkeyPatch) -> list[Path]:
    """Replace Pandoc and latexmk; the returned list records every latexmk call."""
    calls: list[Path] = []

    def run_pandoc(doc: object, fmt: str, out: Path, extra: list[str]) -> None:
        out.parent.mkdir(parents=True, exist_ok=True)
        out.write_text("\\documentclass{article}", encoding="utf-8")

    def run_latexmk(
        tex: Path, out_dir: Path, cwd: Path, env: dict[str, str]
    ) -> tuple[subprocess.CompletedProcess[str], Path, str]:
        calls.append(tex)
        (out_dir / f"{tex.stem}.pdf").write_bytes(b"%PDF")
        return subprocess.CompletedProcess([], 0, "", ""), out_dir / f"{tex.stem}.log", OVERFULL_LOG

    monkeypatch.setattr(build, "run_pandoc", run_pandoc)
    monkeypatch.setattr(build, "run_latexmk", run_latexmk)
    monkeypatch.setattr(build, "pdf_env", lambda _source: {})
    return calls


def test_fresh_pdf_repeats_the_warnings_of_its_build(tmp_path: Path, fake_tex: list[Path]) -> None:
    paths = BuildPaths.from_dirs(tmp_path)
    doc = SimpleNamespace(
        course="algebra", out_name="14_dec09", rel="notes/algebra/14_dec09.md", path=tmp_path
    )

    first = build.build_pdf(paths, doc)  # ty: ignore[invalid-argument-type]
    second = build.build_pdf(paths, doc)  # ty: ignore[invalid-argument-type]

    assert len(fake_tex) == 1
    assert first == ["notes/algebra/14_dec09.md: overfull box 5.71217pt (line 97 in 14_dec09.tex)"]
    assert second == first


def test_stamp_without_warnings_forces_a_rebuild(tmp_path: Path, fake_tex: list[Path]) -> None:
    paths = BuildPaths.from_dirs(tmp_path)
    doc = SimpleNamespace(
        course="algebra", out_name="14_dec09", rel="notes/algebra/14_dec09.md", path=tmp_path
    )
    build.build_pdf(paths, doc)  # ty: ignore[invalid-argument-type]
    stamp = paths.tex / "algebra" / "14_dec09.hash"
    # A stamp from an older build kept only the digest and lost the warnings.
    stamp.write_text(json.loads(stamp.read_text())["digest"])

    assert build.build_pdf(paths, doc)  # ty: ignore[invalid-argument-type]
    assert len(fake_tex) == 2
