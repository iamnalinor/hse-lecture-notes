import json
import subprocess
import sys
from collections.abc import Iterator
from pathlib import Path
from types import SimpleNamespace
from typing import Any

import pytest

import build
from notes_build import common
from notes_build.common import BuildError, BuildPaths, Cheatsheet

OVERFULL_LOG = "Overfull \\hbox (5.71217pt too wide) in paragraph at lines 97--98\n"
WARNING = "notes/algebra/14_dec09.md: overfull box 5.71217pt (line 97 in 14_dec09.tex)"


class Toolchain(SimpleNamespace):
    templates: Path
    filter: Path
    setup: Path
    build_code: Path
    tex: list[str | None]

    def change(self, path: Path) -> None:
        """Edit an input between two runs, as a commit between two CI builds does."""
        path.write_text(path.read_text() + "%\n")
        build.toolchain_digest.cache_clear()


@pytest.fixture()
def toolchain(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Iterator[Toolchain]:
    """Point the toolchain fingerprint at editable copies of the templates, filter, setup.sh and build code."""
    monkeypatch.setattr(common, "ROOT", tmp_path)
    root = tmp_path / "toolchain"
    (root / "templates").mkdir(parents=True)
    tc = Toolchain(
        templates=root / "templates" / "notes.sty",
        filter=root / "notes.lua",
        setup=root / "setup.sh",
        build_code=root / "build.py",
        tex=["tlpdb-1"],
    )
    for p in (tc.templates, tc.filter, tc.setup, tc.build_code):
        p.write_text("v1\n")
    monkeypatch.setattr(build, "TEMPLATES", root / "templates")
    monkeypatch.setattr(build, "FILTER", tc.filter)
    monkeypatch.setattr(build, "SETUP_SCRIPT", tc.setup)
    monkeypatch.setattr(build, "BUILD_CODE", (tc.build_code,))
    monkeypatch.setattr(build, "tex_installation_digest", lambda: tc.tex[0])
    build.toolchain_digest.cache_clear()
    yield tc
    build.toolchain_digest.cache_clear()


@pytest.fixture()
def fake_tex(monkeypatch: pytest.MonkeyPatch, toolchain: Toolchain) -> list[Path]:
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
        log = OVERFULL_LOG + "Output written on x.pdf (1 page, 100 bytes).\n"
        return subprocess.CompletedProcess([], 0, "", ""), out_dir / f"{tex.stem}.log", log

    monkeypatch.setattr(build, "run_pandoc", run_pandoc)
    monkeypatch.setattr(build, "run_latexmk", run_latexmk)
    monkeypatch.setattr(build, "pdf_env", lambda _source: {"TEXINPUTS": ""})
    return calls


def make_doc(
    src: Path, name: str = "14_dec09", kind: str = "notes", *, has_pdf: bool = True
) -> SimpleNamespace:
    return SimpleNamespace(
        course="algebra",
        out_name=name,
        week_id=name,
        rel=f"{kind}/algebra/{name}.md",
        path=src,
        kind=kind,
        has_pdf=has_pdf,
        meta={},
    )


def make_sheet(src: Path) -> Cheatsheet:
    path = src / "prep" / "algebra" / "cheatsheet" / "kr1-cheatsheet-1side.tex"
    path.parent.mkdir(parents=True)
    path.write_text("\\documentclass{article}", encoding="utf-8")
    return Cheatsheet(path, "algebra", "kr1", "1side", src)


def test_fresh_pdf_repeats_the_warnings_of_its_build(tmp_path: Path, fake_tex: list[Path]) -> None:
    paths = BuildPaths.from_dirs(tmp_path)
    doc = make_doc(tmp_path)

    first = build.build_pdf(paths, doc)  # ty: ignore[invalid-argument-type]
    second = build.build_pdf(paths, doc)  # ty: ignore[invalid-argument-type]

    assert len(fake_tex) == 1
    assert first == [WARNING]
    assert second == first


def test_stamp_without_warnings_forces_a_rebuild(tmp_path: Path, fake_tex: list[Path]) -> None:
    paths = BuildPaths.from_dirs(tmp_path)
    doc = make_doc(tmp_path)
    build.build_pdf(paths, doc)  # ty: ignore[invalid-argument-type]
    stamp = paths.tex / "algebra" / "14_dec09.hash"
    # A stamp from an older build kept only the digest and lost the warnings.
    stamp.write_text(json.loads(stamp.read_text())["digest"])

    assert build.build_pdf(paths, doc)  # ty: ignore[invalid-argument-type]
    assert len(fake_tex) == 2


@pytest.mark.parametrize("damaged", [b"", b"%PDF of another build"])
def test_a_damaged_pdf_is_built_again(tmp_path: Path, fake_tex: list[Path], damaged: bytes) -> None:
    paths = BuildPaths.from_dirs(tmp_path)
    doc = make_doc(tmp_path)
    build.build_pdf(paths, doc)  # ty: ignore[invalid-argument-type]
    pdf = paths.pdf / "algebra" / "14_dec09.pdf"
    good = pdf.read_bytes()
    pdf.write_bytes(damaged)

    assert build.build_pdf(paths, doc) == [WARNING]  # ty: ignore[invalid-argument-type]
    assert len(fake_tex) == 2
    assert pdf.read_bytes() == good


def test_a_page_that_is_too_high_is_reported_without_a_line() -> None:
    log = "Overfull \\vbox (12.0pt too high) has occurred while \\output is active []\n\n[3]\nline 7\n"
    assert build.overfull_warnings("a.md", log, "a.tex") == ["a.md: overfull box 12.0pt (page in a.tex)"]
    assert build.overfull_warnings("a.md", OVERFULL_LOG) == ["a.md: overfull box 5.71217pt (line 97)"]


def test_a_cheatsheet_with_unresolved_references_is_reported(
    tmp_path: Path, fake_tex: list[Path], monkeypatch: pytest.MonkeyPatch
) -> None:
    fake = build.run_latexmk

    def run_latexmk(*args: Any) -> tuple[subprocess.CompletedProcess[str], Path, str]:
        res, log, text = fake(*args)
        return res, log, text.replace(OVERFULL_LOG, "LaTeX Warning: There were undefined references.\n")

    monkeypatch.setattr(build, "run_latexmk", run_latexmk)
    warnings = build.build_cheatsheet(BuildPaths.from_dirs(tmp_path), make_sheet(tmp_path))
    assert len(warnings) == 1 and "unresolved references" in warnings[0]


def test_latexmk_without_a_new_log_is_an_error(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    done = subprocess.CompletedProcess(["latexmk"], 0, "", "")
    monkeypatch.setattr(subprocess, "run", lambda *_args, **_kwargs: done)
    (tmp_path / "a.log").write_text("an old log")
    with pytest.raises(BuildError, match="left no log"):
        build.run_latexmk(tmp_path / "a.tex", tmp_path, tmp_path, {})


@pytest.mark.parametrize("changed", ["templates", "filter", "setup", "build_code"])
def test_a_toolchain_file_change_rebuilds_notes_and_cheatsheets(
    tmp_path: Path, fake_tex: list[Path], toolchain: Toolchain, changed: str
) -> None:
    paths = BuildPaths.from_dirs(tmp_path)
    doc, sheet = make_doc(tmp_path), make_sheet(tmp_path)
    build.build_pdf(paths, doc)  # ty: ignore[invalid-argument-type]
    build.build_cheatsheet(paths, sheet)

    toolchain.change(getattr(toolchain, changed))
    build.build_pdf(paths, doc)  # ty: ignore[invalid-argument-type]
    build.build_cheatsheet(paths, sheet)

    assert len(fake_tex) == 4


def test_a_lower_overfull_tolerance_rebuilds_instead_of_replaying_old_warnings(
    tmp_path: Path, fake_tex: list[Path], monkeypatch: pytest.MonkeyPatch
) -> None:
    paths = BuildPaths.from_dirs(tmp_path)
    doc = make_doc(tmp_path)
    monkeypatch.setattr(build, "OVERFULL_TOLERANCE_PT", 6.0)
    assert build.build_pdf(paths, doc) == []  # ty: ignore[invalid-argument-type]

    monkeypatch.setattr(build, "OVERFULL_TOLERANCE_PT", 1.0)
    build.toolchain_digest.cache_clear()

    assert build.build_pdf(paths, doc) == [WARNING]  # ty: ignore[invalid-argument-type]
    assert len(fake_tex) == 2


def test_changed_latexmk_options_rebuild(
    tmp_path: Path, fake_tex: list[Path], monkeypatch: pytest.MonkeyPatch
) -> None:
    paths = BuildPaths.from_dirs(tmp_path)
    doc = make_doc(tmp_path)
    build.build_pdf(paths, doc)  # ty: ignore[invalid-argument-type]

    monkeypatch.setattr(build, "LATEXMK_ARGS", (*build.LATEXMK_ARGS, "-shell-escape"))
    build.toolchain_digest.cache_clear()
    build.build_pdf(paths, doc)  # ty: ignore[invalid-argument-type]

    assert len(fake_tex) == 2


def test_the_real_fingerprint_covers_the_build_code() -> None:
    names = {p.relative_to(common.ROOT).as_posix() for p in build.BUILD_CODE}
    assert names == {"pipeline/build.py", "pipeline/notes_build/common.py"}
    assert all(p.is_file() for p in build.BUILD_CODE)
    assert build.SETUP_SCRIPT == common.ROOT / "pipeline" / "setup.sh"
    assert build.SETUP_SCRIPT.is_file()


def test_a_different_tex_installation_rebuilds(
    tmp_path: Path, fake_tex: list[Path], toolchain: Toolchain
) -> None:
    paths = BuildPaths.from_dirs(tmp_path)
    doc = make_doc(tmp_path)
    build.build_pdf(paths, doc)  # ty: ignore[invalid-argument-type]

    toolchain.tex[0] = "tlpdb-2"  # e.g. tlmgr installed or updated a package
    build.toolchain_digest.cache_clear()
    build.build_pdf(paths, doc)  # ty: ignore[invalid-argument-type]

    assert len(fake_tex) == 2


def test_an_unidentified_tex_installation_always_rebuilds(
    tmp_path: Path, fake_tex: list[Path], toolchain: Toolchain
) -> None:
    paths = BuildPaths.from_dirs(tmp_path)
    doc = make_doc(tmp_path)
    toolchain.tex[0] = None

    assert build.build_pdf(paths, doc) == [WARNING]  # ty: ignore[invalid-argument-type]
    assert build.build_pdf(paths, doc) == [WARNING]  # ty: ignore[invalid-argument-type]
    assert len(fake_tex) == 2
    assert not (paths.tex / "algebra" / "14_dec09.hash").exists()


def run_main(monkeypatch: pytest.MonkeyPatch, src: Path, docs: list[SimpleNamespace], *args: str) -> int:
    """Run build.py on fake documents: no index, no HTML, cheat sheets from src/prep."""
    monkeypatch.setattr(build, "discover", lambda _src: docs)
    monkeypatch.setattr(build, "discover_legal", lambda _src: [])
    monkeypatch.setattr(build, "build_index", lambda *_: {})
    monkeypatch.setattr(sys, "argv", ["build.py", "--src", str(src), "--no-html", "-j", "1", *args])
    return build.main()


def test_strict_fails_the_same_way_when_every_pdf_comes_from_the_cache(
    tmp_path: Path,
    fake_tex: list[Path],
    monkeypatch: pytest.MonkeyPatch,
    capsys: pytest.CaptureFixture[str],
) -> None:
    sheet = make_sheet(tmp_path)
    docs = [make_doc(tmp_path), make_doc(tmp_path, "kr1", kind="prep")]
    monkeypatch.setattr(build, "find_cheatsheets", lambda _src, _course, _prep: [sheet])

    runs = []
    for _ in range(2):
        code = run_main(monkeypatch, tmp_path, docs, "--strict")
        runs.append((code, sorted(capsys.readouterr().err.splitlines())))

    assert len(fake_tex) == 3  # two documents and one cheat sheet, built only by the first run
    assert runs[0][0] == 1
    assert runs[1] == runs[0]
    assert sum("overfull" in line for line in runs[0][1]) == 3


def test_a_document_without_a_pdf_is_not_built_and_loses_its_old_pdf(
    tmp_path: Path, fake_tex: list[Path], monkeypatch: pytest.MonkeyPatch
) -> None:
    paths = BuildPaths.from_dirs(tmp_path)
    run_main(monkeypatch, tmp_path, [make_doc(tmp_path, "exam1", kind="prep")])
    assert [p.name for p in paths.pdf.glob("*/*.pdf")] == ["exam1.pdf"]

    run_main(monkeypatch, tmp_path, [make_doc(tmp_path, "exam1", kind="prep", has_pdf=False)])
    assert list(paths.pdf.glob("*/*.pdf")) == []
    assert len(fake_tex) == 1


def test_a_full_build_prunes_pdfs_of_removed_documents(
    tmp_path: Path, fake_tex: list[Path], monkeypatch: pytest.MonkeyPatch
) -> None:
    paths = BuildPaths.from_dirs(tmp_path)
    kept, removed = make_doc(tmp_path, "01_sep01"), make_doc(tmp_path, "02_sep08")
    run_main(monkeypatch, tmp_path, [kept, removed])
    pdfs = {p.name for p in paths.pdf.glob("*/*.pdf")}
    assert pdfs == {"01_sep01.pdf", "02_sep08.pdf"}

    # A partial build must not drop PDFs that it did not select.
    run_main(monkeypatch, tmp_path, [kept, removed], "--only", "notes/algebra/01_sep01.md")
    assert {p.name for p in paths.pdf.glob("*/*.pdf")} == pdfs

    run_main(monkeypatch, tmp_path, [kept])
    assert {p.name for p in paths.pdf.glob("*/*.pdf")} == {"01_sep01.pdf"}
    assert {p.name for p in paths.tex.rglob("*.hash")} == {"01_sep01.hash"}
    assert len(fake_tex) == 2  # the kept note was never rebuilt
