"""Validate lecture notes, theory pages, syllabuses, and exam preparation materials.

uv run pipeline/lint.py
uv run pipeline/lint.py content/notes/algebra/04_sep23_determinant_properties.md
uv run pipeline/lint.py --strict  # Treat warnings as errors.
"""

import argparse
import dataclasses
import datetime as dt
import json
import sys
from pathlib import Path
from typing import Any

sys.path.insert(0, str(Path(__file__).resolve().parent))
from build import build_index
from notes_build import curriculum, pud, ticket_bank
from notes_build.common import CONFIG, CONTENT, BuildError, BuildPaths, Doc, discover, discover_extra
from notes_build.legal import lint_legal
from notes_lint.common import Report
from notes_lint.notes import lint_notes
from notes_lint.prep import lint_prep
from notes_lint.reference import lint_program, lint_theory


def extra_config(cfg: dict[str, Any], doc: Doc) -> dict[str, Any]:
    """Course config for a note outside the catalog: its course has no schedule and keeps practice."""
    date = dt.date.fromisoformat(str(doc.meta.get("date")))
    course = {"name": doc.meta.get("course_name"), "weekday": date.weekday(), "has_practice": True}
    return {**cfg, "courses": {**cfg["courses"], doc.course: course}}


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("files", nargs="*", type=Path)
    ap.add_argument("--strict", action="store_true")
    ap.add_argument("--src", type=Path, default=CONTENT)
    args = ap.parse_args()
    paths = BuildPaths.from_dirs(args.src)

    cfg = json.loads(CONFIG.read_text(encoding="utf-8"))
    rep = Report()
    try:
        # Extra notes are linted as notes: their labels join the index only for this run.
        extra = [dataclasses.replace(d, kind="notes") for d in discover_extra(paths.src)]
        docs = [*discover(paths.src), *extra]
        index = build_index(paths, docs, 8)
    except BuildError as e:
        print(f"ERROR: {e}")
        return 1
    labels = index["labels"]
    wanted = {
        p.with_name(p.name.removesuffix(ticket_bank.BANK_SUFFIX) + ".md").resolve()
        if p.name.endswith(ticket_bank.BANK_SUFFIX)
        else p.resolve()
        for p in args.files
    }
    for d in docs:
        if wanted and d.path.resolve() not in wanted:
            continue
        if d in extra:
            lint_notes(d.path, d.rel, extra_config(cfg, d), labels, rep)
        elif d.kind == "notes":
            lint_notes(d.path, d.rel, cfg, labels, rep)
        elif d.kind == "prep":
            lint_prep(d.path, d.rel, cfg, labels, rep, src=paths.src)
        elif d.kind == "program":
            lint_program(d.path, d.rel, cfg, labels, rep)
        else:
            lint_theory(d.path, d.rel, labels, rep)

    if not wanted:
        for p in sorted((paths.src / "prep").glob(f"*/*{ticket_bank.BANK_SUFFIX}")):
            page = p.with_name(p.name.removesuffix(ticket_bank.BANK_SUFFIX) + ".md")
            if not page.exists():
                rep.err(p.relative_to(paths.src).as_posix(), f"ticket bank without page {page.name}")

    plan = paths.src / curriculum.FILE
    if plan.exists() and (not wanted or plan.resolve() in wanted):
        try:
            curriculum.export(plan)
        except curriculum.CurriculumError as e:
            rep.err(curriculum.FILE.as_posix(), str(e))

    for path in sorted((paths.src / pud.DIR).glob("*.yaml")):
        if not wanted or path.resolve() in wanted:
            try:
                pud.load(path)
            except pud.PudError as e:
                rep.err(f"{pud.DIR.as_posix()}/{path.name}", str(e))

    lint_legal(paths.src, rep, wanted or None)

    for line in rep.errors + rep.warnings:
        print(line)
    print(f"\n{len(rep.errors)} errors, {len(rep.warnings)} warnings")
    if rep.errors or (args.strict and rep.warnings):
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
