"""Build lecture notes, theory pages, syllabuses, and exam preparation materials.

    uv run pipeline/build.py
    uv run pipeline/build.py --only 'content/notes/algebra/04_*.md'
    uv run pipeline/build.py --no-html --strict

The output contains the global label index, per-course PDFs, and site data.
"""

import argparse
import concurrent.futures as cf
import fnmatch
import functools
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
from notes_build import prep_event, ticket_bank
from notes_build.common import (
    CHEATSHEET_PAGES,
    CONTENT,
    FILTER,
    PIPELINE,
    ROOT,
    TEMPLATES,
    BuildError,
    BuildPaths,
    Cheatsheet,
    Doc,
    discover,
    discover_extra,
    find_cheatsheets,
    pdf_env,
    run_pandoc,
    synced_parts,
    tex_env,
    write_atomic,
    write_json,
)
from notes_build.html import build_html
from notes_build.legal import build_legal_html, discover_legal
from notes_build.site_data import write_site_data


def check_lecture_numbers(docs: list[Doc]) -> None:
    """Lecture numbers order the course, number its blocks and identify old URLs when a lecture slug changes."""
    seen: dict[tuple[str, str], str] = {}
    for doc in docs:
        if doc.kind != "notes":
            continue
        if type(doc.meta.get("lecture")) is not int:
            raise BuildError(f"{doc.rel}: lecture={doc.meta.get('lecture')!r} must be an integer")
        key = (doc.course, doc.week_id[:2])
        if key in seen:
            raise BuildError(
                f"two lectures numbered {key[1]} in course {doc.course}: {seen[key]} and {doc.week_id}"
            )
        seen[key] = doc.week_id


def build_index(paths: BuildPaths, docs: list[Doc], jobs: int) -> dict:
    check_lecture_numbers(docs)
    paths.out.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="idx-", dir=paths.out) as idx_dir:
        index = _collect_index(docs, Path(idx_dir), jobs)
    tmp = paths.out / f"index.json.{os.getpid()}"
    write_json(tmp, index)
    tmp.replace(paths.index_file)
    return index


def _collect_index(docs: list[Doc], idx_dir: Path, jobs: int) -> dict:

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
    return {"labels": labels, "lectures": lectures}


# ----------------------------------------------------------------------------- PDF

# A page that is too high has no line number: «has occurred while \output is active».
OVERFULL_RE = re.compile(r"Overfull \\[hv]box \(([\d.]+)pt too (?:wide|high)\)(?:[^\n]*?\blines? (\d+))?")
OVERFULL_TOLERANCE_PT = 1.0
LATEX_ERROR_LINES = 30
LATEXMK_ARGS = (
    "-xelatex",
    "-g",  # The stamp also tracks the Git timestamp, invisible to latexmk.
    "-interaction=nonstopmode",
    "-halt-on-error",
    "-file-line-error",
)


SETUP_SCRIPT = PIPELINE / "setup.sh"
# Code that runs Pandoc and latexmk for a PDF and turns the log into warnings. The HTML and
# site-data modules do not touch PDFs and stay out, so editing them keeps the cache.
BUILD_CODE = (Path(__file__).resolve(), PIPELINE / "notes_build" / "common.py")


def tex_installation_digest() -> str | None:
    """Hash the package database of the TeX Live tree that provides xelatex.

    texlive.tlpdb lists the revision of every installed package, fonts included, so any
    `tlmgr install` or update changes it. Without it (a distribution-packaged TeX) the
    installation cannot be identified and the caller rebuilds every PDF.
    """
    xelatex = shutil.which("xelatex", path=tex_env()["PATH"])
    if xelatex is None:
        return None
    tlpdb = Path(xelatex).resolve().parents[2] / "tlpkg" / "texlive.tlpdb"
    return hashlib.sha1(tlpdb.read_bytes()).hexdigest() if tlpdb.is_file() else None


@functools.cache
def toolchain_digest() -> str | None:
    """Fingerprint of every PDF input outside the document itself, or None to always rebuild.

    Covers the templates (styles, macros, fonts, courses.json), the Lua filter, the pinned
    TinyTeX version and package list in setup.sh, the installed TeX tree, and the build code
    with its latexmk options and warning rules: a stamp replays the warnings of its build, so
    a changed rule (say, a lower overfull tolerance) must not reuse them. The filter and the
    templates mostly act through the generated .tex, which the stamp hashes as well; hashing
    them directly also covers what LaTeX reads from TEXINPUTS at run time.
    """
    tex = tex_installation_digest()
    if tex is None:
        return None
    files = [p for p in sorted(TEMPLATES.glob("*")) if p.is_file()]
    files += [FILTER, SETUP_SCRIPT, *BUILD_CODE]
    parts = [f"{p.name}:{hashlib.sha1(p.read_bytes()).hexdigest()}" for p in files]
    # The values as well as the files: tests and callers may change them without editing code.
    rules = repr((LATEXMK_ARGS, OVERFULL_RE.pattern, OVERFULL_TOLERANCE_PT))
    return hashlib.sha1("\n".join([*parts, f"tex:{tex}", f"rules:{rules}"]).encode()).hexdigest()


def fresh_warnings(pdf_out: Path, stamp: Path, digest: str | None) -> list[str] | None:
    """Return the warnings of the build that produced an up-to-date PDF, or None to rebuild.

    The stamp keeps the warnings so that a skipped build reports them again and `--strict`
    fails the same way on every run. A stamp of an older format, a PDF other than the one the
    stamp was written for, and a digest of None (an input that cannot be fingerprinted) force a rebuild.
    """
    if digest is None or not pdf_out.exists() or not stamp.exists():
        return None
    try:
        data = json.loads(stamp.read_text(encoding="utf-8"))
    except json.JSONDecodeError:
        return None
    if not isinstance(data, dict) or data.get("digest") != digest:
        return None
    if data.get("pdf") != hashlib.sha1(pdf_out.read_bytes()).hexdigest():
        return None  # truncated or replaced since that build
    warnings = data.get("warnings")
    return warnings if isinstance(warnings, list) else None


def publish_pdf(built: Path, pdf_out: Path, stamp: Path, digest: str | None, warnings: list[str]) -> None:
    """Put the PDF in place, then the stamp that vouches for it."""
    data = built.read_bytes()
    pdf_out.parent.mkdir(parents=True, exist_ok=True)
    write_atomic(pdf_out, data)
    if digest is None:
        stamp.unlink(missing_ok=True)
        return
    record = {"digest": digest, "pdf": hashlib.sha1(data).hexdigest(), "warnings": warnings}
    write_atomic(stamp, json.dumps(record, ensure_ascii=False).encode())


def stamp_digest(*inputs: bytes) -> str | None:
    """Digest of a PDF's own inputs and the shared toolchain; None when the toolchain is unknown."""
    toolchain = toolchain_digest()
    if toolchain is None:
        return None
    h = hashlib.sha1(toolchain.encode())
    for part in inputs:
        # Length prefixes keep ("ab", "c") and ("a", "bc") apart.
        h.update(len(part).to_bytes(8, "big") + part)
    return h.hexdigest()


def run_latexmk(
    tex: Path, out_dir: Path, cwd: Path, env: dict[str, str]
) -> tuple[subprocess.CompletedProcess[str], Path, str]:
    """Run latexmk with XeLaTeX and return the process, log path, and log text."""
    log = out_dir / f"{tex.stem}.log"
    log.unlink(missing_ok=True)  # the warnings must come from this run
    res = subprocess.run(
        ["latexmk", *LATEXMK_ARGS, f"-outdir={out_dir}", str(tex)],
        capture_output=True,
        text=True,
        env=env,
        cwd=cwd,
        check=False,
    )
    if res.returncode == 0 and not log.exists():
        raise BuildError(f"latexmk succeeded on {tex.name} but left no log {log}: its warnings are unknown")
    return res, log, log.read_text(encoding="utf-8", errors="replace") if log.exists() else ""


def latex_failure(rel: str, res: subprocess.CompletedProcess[str], log: Path, log_text: str) -> BuildError:
    errs = [ln for ln in log_text.splitlines() if ln.startswith("!") or ".tex:" in ln]
    tail = "\n".join(errs[:LATEX_ERROR_LINES]) or res.stdout[-3000:]
    return BuildError(f"xelatex failed on {rel}:\n{tail}\n(full log: {log})")


def reference_warnings(rel: str, log_text: str, log: Path) -> list[str]:
    if "There were undefined references" in log_text or "Hyper reference" in log_text:
        return [f"{rel}: the PDF has unresolved references (see {log.name})"]
    return []


def overfull_warnings(rel: str, log_text: str, tex_name: str | None = None) -> list[str]:
    warnings = []
    for m in OVERFULL_RE.finditer(log_text):
        pt = float(m.group(1))
        if pt > OVERFULL_TOLERANCE_PT:
            places = [f"line {m.group(2)}"] if m.group(2) else ["page"]
            places += [f"in {tex_name}"] if tex_name else []
            warnings.append(f"{rel}: overfull box {pt}pt ({' '.join(places)})")
    return warnings


def pdf_outputs(paths: BuildPaths, doc: Doc) -> tuple[Path, Path]:
    """The PDF of a document and the stamp that records how it was built."""
    return paths.pdf / doc.course / f"{doc.out_name}.pdf", paths.tex / doc.course / f"{doc.out_name}.hash"


def cheatsheet_outputs(paths: BuildPaths, cs: Cheatsheet) -> tuple[Path, Path]:
    return (
        paths.pdf / cs.course / f"{cs.out_name}.pdf",
        paths.tex / cs.course / "cheatsheet" / f"{cs.out_name}.hash",
    )


def prune_outputs(paths: BuildPaths, keep: set[Path]) -> list[Path]:
    """Delete PDFs and stamps that no current document produces and return them.

    CI restores build/ from a cache, so a removed or renamed note would otherwise keep
    its old PDF in the artifact and the release.
    """
    stale = [p for p in [*paths.pdf.glob("*/*.pdf"), *paths.tex.rglob("*.hash")] if p.resolve() not in keep]
    for p in stale:
        p.unlink()
    return stale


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
            *prep_event.pandoc_args(prep_event.of_doc(doc)),
        ],
    )
    pdf_out, stamp = pdf_outputs(paths, doc)
    env = pdf_env(doc.path)
    digest = stamp_digest(tmp.read_bytes(), env.get("SOURCE_DATE_EPOCH", "").encode())
    cached = fresh_warnings(pdf_out, stamp, digest)
    if cached is not None:
        tmp.unlink()
        return cached
    tmp.replace(tex)
    res, log, log_text = run_latexmk(tex, tex_dir, tex_dir, env)
    if res.returncode != 0:
        raise latex_failure(doc.rel, res, log, log_text)
    warnings = reference_warnings(doc.rel, log_text, log) + overfull_warnings(doc.rel, log_text, tex.name)
    publish_pdf(tex.with_suffix(".pdf"), pdf_out, stamp, digest, warnings)
    return warnings


PAGES_RE = re.compile(r"Output written on .*?\((\d+) pages?")


def build_cheatsheet(paths: BuildPaths, cs: Cheatsheet) -> list[str]:
    src_dir = cs.path.parent
    tex_dir = paths.tex / cs.course / "cheatsheet"
    pdf_out, stamp = cheatsheet_outputs(paths, cs)
    env = pdf_env(src_dir)
    digest = stamp_digest(
        env.get("SOURCE_DATE_EPOCH", "").encode(),
        cs.path.name.encode(),
        *(p.read_bytes() for p in sorted(src_dir.glob("*.tex"))),
    )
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
    warnings = reference_warnings(cs.rel, log_text, log) + overfull_warnings(cs.rel, log_text)
    publish_pdf(tex_dir / f"{cs.path.stem}.pdf", pdf_out, stamp, digest, warnings)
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


def _source_patterns(pattern: str, src: Path) -> set[str]:
    patterns = {Path(pattern).as_posix()}
    for base in (ROOT, Path.cwd()):
        candidate = (base / pattern).resolve()
        if candidate.is_relative_to(src):
            patterns.add(candidate.relative_to(src).as_posix())
    return patterns


def select_targets(docs: list[Doc], only: list[str], src: Path) -> list[Doc]:
    """Resolve selection patterns, including bank files that select their preparation page."""
    patterns = []
    for raw in only:
        candidates = _source_patterns(raw, src)
        for pattern in sorted(candidates):
            if pattern.endswith(ticket_bank.BANK_SUFFIX):
                patterns.append(pattern.removesuffix(ticket_bank.BANK_SUFFIX) + ".md")
            else:
                patterns.append(pattern)
    targets = [d for d in docs if any(fnmatch.fnmatch(d.rel, pat) or d.rel == pat for pat in patterns)]
    if not targets:
        raise BuildError(f"--only {patterns}: no files")
    return targets


def build_all(args: argparse.Namespace, failures: list[str]) -> list[str]:
    """Return warnings and append errors from individual targets to failures."""
    paths = BuildPaths.from_dirs(args.src, args.out)
    docs = discover(paths.src)
    legal_docs = discover_legal(paths.src)
    extra_docs = discover_extra(paths.src)
    index = build_index(paths, docs, args.jobs)
    if args.only:
        all_targets = select_targets([*docs, *legal_docs, *extra_docs], args.only, paths.src)
        targets = [d for d in all_targets if d.kind not in ("legal", "extra")]
        legal_targets = [d for d in all_targets if d.kind == "legal"]
        extra_targets = [d for d in all_targets if d.kind == "extra"]
    else:
        targets = docs
        legal_targets = legal_docs
        extra_targets = extra_docs
    warnings: list[str] = []
    if not args.no_pdf:
        pdf_targets = [d for d in targets if d.has_pdf]
        toolchain_digest()  # once, before the worker threads would each compute it
        sheets = [
            c for d in targets if d.kind == "prep" for c in find_cheatsheets(paths.src, d.course, d.week_id)
        ]
        for doc_warnings in run_parallel("PDF", partial(build_pdf, paths), pdf_targets, args.jobs, failures):
            warnings += doc_warnings
        for doc_warnings in run_parallel(
            "PDF", partial(build_cheatsheet, paths), sheets, args.jobs, failures
        ):
            warnings += doc_warnings
        if not args.only:
            keep = {p.resolve() for d in pdf_targets for p in pdf_outputs(paths, d)}
            keep |= {p.resolve() for c in sheets for p in cheatsheet_outputs(paths, c)}
            for p in prune_outputs(paths, keep):
                print(f"PDF  rm  {p.relative_to(paths.out)}")
    if not args.no_html:
        if not args.only and paths.site.exists():
            # A full build writes everything here again: what is left would be a removed page or syllabus.
            shutil.rmtree(paths.site)
        metas = run_parallel("HTML", partial(build_html, paths), targets, args.jobs, failures)
        legal_metas = run_parallel(
            "HTML", partial(build_legal_html, paths), legal_targets, args.jobs, failures
        )
        extra_metas = run_parallel("HTML", partial(build_html, paths), extra_targets, args.jobs, failures)
        if not args.only:
            write_site_data(paths, index, [*metas, *extra_metas], legal_metas)
    return warnings


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument(
        "--only",
        nargs="*",
        help="Match globs relative to --src, the repository or the working directory "
        "(e.g. content/notes/algebra/04_*.md). Absolute paths under --src also work.",
    )
    ap.add_argument("--no-pdf", action="store_true")
    ap.add_argument("--no-html", action="store_true")
    ap.add_argument("--strict", action="store_true", help="Treat warnings as errors.")
    ap.add_argument("-j", "--jobs", type=int, default=os.cpu_count() or 2)
    ap.add_argument(
        "--src", type=Path, default=CONTENT, help="Directory containing notes/, theory/, and prep/."
    )
    ap.add_argument(
        "--out",
        type=Path,
        default=None,
        help="Output directory (default: build/ in the repository root, or under a custom --src).",
    )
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
