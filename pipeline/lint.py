"""Validate lecture notes, theory pages, syllabuses, and exam preparation materials.

uv run pipeline/lint.py
uv run pipeline/lint.py content/notes/algebra/04_sep23_determinant_properties.md
uv run pipeline/lint.py --strict  # Treat warnings as errors.
"""

import argparse
import dataclasses
import json
import sys
import tempfile
from pathlib import Path
from typing import Any

sys.path.insert(0, str(Path(__file__).resolve().parent))
from build import build_index
from notes_build import curriculum, pud, ticket_bank, topics
from notes_build.common import CONFIG, CONTENT, BuildError, BuildPaths, Doc, discover, discover_extra
from notes_build.legal import lint_legal
from notes_lint.common import Report, font_glyphs, parse_day
from notes_lint.notes import EXTRA_FIELDS, lint_notes
from notes_lint.prep import lint_prep
from notes_lint.reference import lint_theory


def extra_config(cfg: dict[str, Any], doc: Doc) -> dict[str, Any]:
    """Course config for a note outside the catalog: its course has no schedule and keeps practice."""
    date = parse_day(Report(), doc.rel, doc.meta, "date")
    course = {
        "weekday": date.weekday() if date else None,
        "has_practice": True,
    }
    return {**cfg, "courses": {**cfg["courses"], doc.course: course}}


def lint_target(path: Path) -> Path:
    """The file that covers `path`: a ticket bank is checked with its page."""
    if path.name.endswith(ticket_bank.BANK_SUFFIX):
        path = path.with_name(path.name.removesuffix(ticket_bank.BANK_SUFFIX) + ".md")
    return path.resolve()


def print_report(rep: Report, strict: bool) -> int:
    """Print the findings and return the exit code."""
    if font_glyphs() is None:
        # Not a warning: machines without TeX must be able to run the strict linter.
        print("NOTE: kpsewhich finds no fonts of the PDF, characters missing from them are not reported")
    for line in rep.errors + rep.warnings:
        print(line)
    print(f"\n{len(rep.errors)} errors, {len(rep.warnings)} warnings")
    return int(bool(rep.errors or (strict and rep.warnings)))


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("files", nargs="*", type=Path)
    ap.add_argument("--strict", action="store_true")
    ap.add_argument("--src", type=Path, default=CONTENT)
    args = ap.parse_args()
    paths = BuildPaths.from_dirs(args.src)

    cfg = json.loads(CONFIG.read_text(encoding="utf-8"))
    rep = Report()
    wanted = {lint_target(p) for p in args.files}
    try:
        # Extra notes are linted as notes: their labels join the index only for this run.
        extra = [dataclasses.replace(d, kind="notes") for d in discover_extra(paths.src)]
        docs = discover(paths.src)
        has_notes = any(d.kind == "notes" and (not wanted or d.path.resolve() in wanted) for d in docs)
        by_course = topics.load(paths.src) if has_notes else {}
        docs.extend(extra)
        # The index of a build has no extra notes: keep the one in build/ as it is.
        with tempfile.TemporaryDirectory(prefix="hse-notes-lint-") as out:
            index = build_index(BuildPaths.from_dirs(args.src, Path(out)), docs, 8)
    except BuildError as e:
        print(f"ERROR: {e}")
        return 1
    labels = index["labels"]
    checked: set[Path] = set()
    for d in docs:
        if wanted and d.path.resolve() not in wanted:
            continue
        checked.add(d.path.resolve())
        if d in extra:
            lint_notes(d.path, d.rel, extra_config(cfg, d), labels, rep, [], EXTRA_FIELDS)
        elif d.kind == "notes":
            lint_notes(d.path, d.rel, cfg, labels, rep, by_course.get(d.course, []))
        elif d.kind == "prep":
            lint_prep(d.path, d.rel, cfg, labels, rep, src=paths.src)
        else:
            lint_theory(d.path, d.rel, labels, rep)

    for p in sorted((paths.src / "prep").glob(f"*/*{ticket_bank.BANK_SUFFIX}")):
        page = lint_target(p)
        if not page.exists() and (not wanted or page in wanted):
            checked.add(page)
            rep.err(p.relative_to(paths.src).as_posix(), f"ticket bank without page {page.name}")

    plan = paths.src / curriculum.FILE
    if plan.exists() and (not wanted or plan.resolve() in wanted):
        checked.add(plan.resolve())
        try:
            curriculum.export(plan)
        except curriculum.CurriculumError as e:
            rep.err(curriculum.FILE.as_posix(), str(e))

    for path in sorted((paths.src / pud.DIR).glob("*.yaml")):
        if not wanted or path.resolve() in wanted:
            checked.add(path.resolve())
            try:
                pud.load(path)
            except pud.PudError as e:
                rep.err(f"{pud.DIR.as_posix()}/{path.name}", str(e))

    checked |= lint_legal(paths.src, rep, wanted or None)
    for p in args.files:
        # A bank that does not exist must not pass for its page.
        if not p.is_file() or lint_target(p) not in checked:
            rep.err(str(p), "not checked: no such file among the sources of the linter")

    return print_report(rep, args.strict)


if __name__ == "__main__":
    sys.exit(main())
