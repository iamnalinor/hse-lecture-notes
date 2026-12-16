"""Build lecture notes, theory pages, syllabuses, and exam preparation materials.

    uv run scripts/build.py
    uv run scripts/build.py --only 'notes/algebra/04_*.md'
    uv run scripts/build.py --no-html --strict

The output contains the global label index, per-course PDFs, and site data.
"""

import argparse
import concurrent.futures as cf
import fnmatch
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
from collections.abc import Callable
from functools import partial
from pathlib import Path
from typing import Protocol

sys.path.insert(0, str(Path(__file__).resolve().parent))
import ticket_bank
from notes_build.common import (
    CHEATSHEET_PAGES,
    ROOT,
    TEMPLATES,
    BuildError,
    BuildPaths,
    Cheatsheet,
    Doc,
    discover,
    find_cheatsheets,
    pdf_env,
    run_pandoc,
    synced_parts,
    write_json,
)
from notes_build.html import build_html
from notes_build.legal import build_legal_html, discover_legal
from notes_build.site_data import write_site_data


def check_lecture_numbers(docs: list[Doc]) -> None:
    """Lecture numbers identify old URLs when a lecture slug changes."""
    seen: dict[tuple[str, str], str] = {}
    for doc in docs:
        if doc.kind != "notes":
            continue
        key = (doc.course, doc.week_id[:2])
        if key in seen:
            raise BuildError(
                f"two lectures numbered {key[1]} in course {doc.course}: {seen[key]} and {doc.week_id}"
            )
        seen[key] = doc.week_id


def build_index(paths: BuildPaths, docs: list[Doc], jobs: int) -> dict:
    check_lecture_numbers(docs)
    paths.out.mkdir(parents=True, exist_ok=True)
    idx_dir = Path(tempfile.mkdtemp(prefix="idx-", dir=paths.out))

    def one(doc: Doc) -> Path:
        out = idx_dir / doc.course / f"{doc.out_name}.json"
        # Pandoc on Windows cannot write to os.devnull; the native output itself is unused.
        sink = out.with_suffix(".native")
        run_pandoc(doc, "native", sink, ["-M", "notes_mode=index", "-M", f"notes_out={out}"])
        return out

    with cf.ThreadPoolExecutor(jobs) as ex:
        index_parts = list(ex.map(one, docs))

    labels: dict[str, dict] = {}
    lectures: dict[str, list] = {}
    errors = []
    for doc, p in zip(docs, index_parts, strict=True):
        data = json.loads(p.read_text(encoding="utf-8"))
        if doc.kind != "notes":
            continue
        course_labels = labels.setdefault(doc.course, {})
        for lid in data.get("label_order") or []:
            e = data["labels"][lid]
            if lid in course_labels:
                errors.append(f"label {lid} is defined in both {course_labels[lid]['file']} and {doc.rel}")
                continue
            e.update(
                course=doc.course,
                lecture=data["lecture"],
                week_id=doc.week_id,
                file=doc.rel,
            )
            course_labels[lid] = e
        lectures.setdefault(doc.course, []).append(
            {
                "lecture": data["lecture"],
                "week_id": doc.week_id,
                "title": data.get("title"),
                "date": data.get("date"),
                "synced": synced_parts(doc.meta.get("synced")),
                "file": doc.rel,
            }
        )
    if errors:
        raise BuildError("\n".join(errors))
    for v in lectures.values():
        v.sort(key=lambda x: x["lecture"])
    index = {"labels": labels, "lectures": lectures}
    shutil.rmtree(idx_dir, ignore_errors=True)
    tmp = paths.out / f"index.json.{os.getpid()}"
    write_json(tmp, index)
    tmp.replace(paths.index_file)
    return index


# ----------------------------------------------------------------------------- PDF

OVERFULL_RE = re.compile(r"Overfull \\[hv]box \(([\d.]+)pt too (?:wide|high)\)[^\n]*lines? (\d+)")
OVERFULL_TOLERANCE_PT = 1.0
LATEX_ERROR_LINES = 30


def fresh_warnings(pdf_out: Path, stamp: Path, digest: str) -> list[str] | None:
    """Return the warnings of the build that produced an up-to-date PDF, or None to rebuild.

    The stamp keeps the warnings so that a skipped build reports them again and `--strict`
    fails the same way on every run. A stamp without them (older format) forces a rebuild.
    """
    if not pdf_out.exists() or not stamp.exists():
        return None
    try:
        data = json.loads(stamp.read_text(encoding="utf-8"))
    except json.JSONDecodeError:
        return None
    if not isinstance(data, dict) or data.get("digest") != digest:
        return None
    warnings = data.get("warnings")
    return warnings if isinstance(warnings, list) else None


def write_stamp(stamp: Path, digest: str, warnings: list[str]) -> None:
    stamp.write_text(
        json.dumps({"digest": digest, "warnings": warnings}, ensure_ascii=False), encoding="utf-8"
    )


def run_latexmk(
    tex: Path, out_dir: Path, cwd: Path, env: dict[str, str]
) -> tuple[subprocess.CompletedProcess[str], Path, str]:
    """Run latexmk with XeLaTeX and return the process, log path, and log text."""
    res = subprocess.run(
        [
            "latexmk",
            "-xelatex",
            "-g",  # The stamp also tracks the Git timestamp, invisible to latexmk.
            "-interaction=nonstopmode",
            "-halt-on-error",
            "-file-line-error",
            f"-outdir={out_dir}",
            str(tex),
        ],
        capture_output=True,
        text=True,
        env=env,
        cwd=cwd,
        check=False,
    )
    log = out_dir / f"{tex.stem}.log"
    return res, log, log.read_text(encoding="utf-8", errors="replace") if log.exists() else ""


def latex_failure(rel: str, res: subprocess.CompletedProcess[str], log: Path, log_text: str) -> BuildError:
    errs = [ln for ln in log_text.splitlines() if ln.startswith("!") or ".tex:" in ln]
    tail = "\n".join(errs[:LATEX_ERROR_LINES]) or res.stdout[-3000:]
    return BuildError(f"xelatex failed on {rel}:\n{tail}\n(full log: {log})")


def overfull_warnings(rel: str, log_text: str, tex_name: str | None = None) -> list[str]:
    warnings = []
    for m in OVERFULL_RE.finditer(log_text):
        pt = float(m.group(1))
        if pt > OVERFULL_TOLERANCE_PT:
            where = f" in {tex_name}" if tex_name else ""
            warnings.append(f"{rel}: overfull box {pt}pt (line {m.group(2)}{where})")
    return warnings


def build_pdf(paths: BuildPaths, doc: Doc) -> list[str]:
    tex_dir = paths.tex / doc.course
    tex = tex_dir / f"{doc.out_name}.tex"
    tmp = tex.with_suffix(".tex.new")
    run_pandoc(
        doc,
        "latex",
        tmp,
        [
            "--template",
            str(TEMPLATES / "notes.latex"),
            "-M",
            "notes_mode=render",
            "-M",
            f"notes_index={paths.index_file}",
        ],
    )
    pdf_out = paths.pdf / doc.course / f"{doc.out_name}.pdf"
    stamp = tex.with_suffix(".hash")
    deps = "".join(
        hashlib.sha1(p.read_bytes()).hexdigest() for p in sorted(TEMPLATES.glob("*")) if p.is_file()
    )
    env = pdf_env(doc.path)
    digest = hashlib.sha1(
        tmp.read_bytes() + deps.encode() + env.get("SOURCE_DATE_EPOCH", "").encode()
    ).hexdigest()
    cached = fresh_warnings(pdf_out, stamp, digest)
    if cached is not None:
        tmp.unlink()
        return cached
    tmp.replace(tex)
    res, log, log_text = run_latexmk(tex, tex_dir, tex_dir, env)
    if res.returncode != 0:
        raise latex_failure(doc.rel, res, log, log_text)
    warnings = []
    if "There were undefined references" in log_text or "Hyper reference" in log_text:
        warnings.append(f"{doc.rel}: the PDF has unresolved references (see {log.name})")
    warnings += overfull_warnings(doc.rel, log_text, tex.name)
    pdf_out.parent.mkdir(parents=True, exist_ok=True)
    shutil.copy2(tex.with_suffix(".pdf"), pdf_out)
    write_stamp(stamp, digest, warnings)
    return warnings


PAGES_RE = re.compile(r"Output written on .*?\((\d+) pages?")


def build_cheatsheet(paths: BuildPaths, cs: Cheatsheet) -> list[str]:
    src_dir = cs.path.parent
    tex_dir = paths.tex / cs.course / "cheatsheet"
    pdf_out = paths.pdf / cs.course / f"{cs.out_name}.pdf"
    stamp = tex_dir / f"{cs.out_name}.hash"
    env = pdf_env(src_dir)
    digest = hashlib.sha1(
        env.get("SOURCE_DATE_EPOCH", "").encode()
        + cs.path.name.encode()
        + b"".join(p.read_bytes() for p in sorted(src_dir.glob("*.tex")))
    ).hexdigest()
    cached = fresh_warnings(pdf_out, stamp, digest)
    if cached is not None:
        return cached
    tex_dir.mkdir(parents=True, exist_ok=True)
    env["TEXINPUTS"] = f"{src_dir}{os.pathsep}{env['TEXINPUTS']}"
    res, log, log_text = run_latexmk(cs.path, tex_dir, src_dir, env)
    if res.returncode != 0:
        raise latex_failure(cs.rel, res, log, log_text)
    pages = [int(n) for n in PAGES_RE.findall(log_text)]
    want = CHEATSHEET_PAGES[cs.variant]
    if pages[-1:] != [want]:
        raise BuildError(
            f"{cs.rel}: {pages[-1] if pages else '?'} pages, but variant {cs.variant} must be exactly {want}"
        )
    pdf_out.parent.mkdir(parents=True, exist_ok=True)
    shutil.copy2(tex_dir / f"{cs.path.stem}.pdf", pdf_out)
    warnings = overfull_warnings(cs.rel, log_text)
    write_stamp(stamp, digest, warnings)
    return warnings


# ----------------------------------------------------------------------------- main


class Target(Protocol):
    @property
    def rel(self) -> str: ...


def run_parallel[T: Target, R](
    kind: str, fn: Callable[[T], R], targets: list[T], jobs: int, failures: list[str]
) -> list[R]:
    """Collect results in completion order and append build errors to failures."""
    results = []
    with cf.ThreadPoolExecutor(jobs) as ex:
        futs = {ex.submit(fn, d): d for d in targets}
        for f in cf.as_completed(futs):
            try:
                results.append(f.result())
                print(f"{kind:<4} ok  {futs[f].rel}")
            except BuildError as e:
                failures.append(str(e))
                print(f"{kind} FAIL {futs[f].rel}")
    return results


def select_targets(docs: list[Doc], only: list[str]) -> list[Doc]:
    """Resolve selection patterns, including bank files that select their preparation page."""
    patterns = [
        p.removesuffix(ticket_bank.BANK_SUFFIX) + ".md" if p.endswith(ticket_bank.BANK_SUFFIX) else p
        for p in only
    ]
    targets = [d for d in docs if any(fnmatch.fnmatch(d.rel, pat) or d.rel == pat for pat in patterns)]
    if not targets:
        raise BuildError(f"--only {patterns}: no files")
    return targets


def build_all(args: argparse.Namespace, failures: list[str]) -> list[str]:
    """Return warnings and append errors from individual targets to failures."""
    paths = BuildPaths.from_dirs(args.src, args.out)
    docs = discover(paths.src)
    legal_docs = discover_legal(paths.src)
    index = build_index(paths, docs, args.jobs)
    if args.only:
        all_targets = select_targets([*docs, *legal_docs], args.only)
        targets = [d for d in all_targets if d.kind != "legal"]
        legal_targets = [d for d in all_targets if d.kind == "legal"]
    else:
        targets = docs
        legal_targets = legal_docs
    warnings: list[str] = []
    if not args.no_pdf:
        sheets = [
            c for d in targets if d.kind == "prep" for c in find_cheatsheets(paths.src, d.course, d.week_id)
        ]
        for doc_warnings in run_parallel("PDF", partial(build_pdf, paths), targets, args.jobs, failures):
            warnings += doc_warnings
        for doc_warnings in run_parallel(
            "PDF", partial(build_cheatsheet, paths), sheets, args.jobs, failures
        ):
            warnings += doc_warnings
    if not args.no_html:
        metas = run_parallel("HTML", partial(build_html, paths), targets, args.jobs, failures)
        legal_metas = run_parallel(
            "HTML", partial(build_legal_html, paths), legal_targets, args.jobs, failures
        )
        if not args.only:
            write_site_data(paths, index, metas, legal_metas)
    return warnings


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--only", nargs="*", help="Build paths matching these globs, relative to --src.")
    ap.add_argument("--no-pdf", action="store_true")
    ap.add_argument("--no-html", action="store_true")
    ap.add_argument("--strict", action="store_true", help="Treat warnings as errors.")
    ap.add_argument("-j", "--jobs", type=int, default=os.cpu_count() or 2)
    ap.add_argument(
        "--src", type=Path, default=ROOT, help="Directory containing notes/, theory/, program/, and prep/."
    )
    ap.add_argument("--out", type=Path, default=None, help="Output directory (default: <src>/build).")
    args = ap.parse_args()

    failures: list[str] = []
    try:
        warnings = build_all(args, failures)
    except BuildError as e:
        print(f"\nERROR: {e}", file=sys.stderr)
        return 1

    for w in warnings:
        print(f"WARNING: {w}", file=sys.stderr)
    for e in failures:
        print(f"\nERROR: {e}", file=sys.stderr)
    return 1 if failures or (args.strict and warnings) else 0


if __name__ == "__main__":
    sys.exit(main())
