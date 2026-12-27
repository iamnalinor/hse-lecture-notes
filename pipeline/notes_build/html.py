import dataclasses
import hashlib
import html
import json
import shutil
import subprocess
from pathlib import Path

from . import prep_event, ticket_bank
from .common import (
    CACHE,
    MARKDOWN,
    TEMPLATES,
    BuildError,
    BuildPaths,
    Doc,
    katex_macros,
    run_pandoc,
    tex_env,
    write_json,
)


def preamble_hash() -> str:
    h = hashlib.sha1()
    for name in ("tikz-standalone.tex", "tikz-preamble.tex", "macros.tex", "fonts.tex"):
        h.update((TEMPLATES / name).read_bytes())
    return h.hexdigest()[:12]


def compile_tikz(code: str, digest: str) -> Path:
    cache_dir = CACHE / "tikz" / preamble_hash()
    svg = cache_dir / f"{digest}.svg"
    if svg.exists():
        return svg
    work = cache_dir / digest
    work.mkdir(parents=True, exist_ok=True)
    src = (TEMPLATES / "tikz-standalone.tex").read_text(encoding="utf-8")
    src = src.replace("\\input{figure-body.tex}", code)
    (work / "fig.tex").write_text(src, encoding="utf-8")
    env = tex_env()
    res = subprocess.run(
        ["xelatex", "-no-pdf", "-interaction=nonstopmode", "-halt-on-error", "fig.tex"],
        cwd=work,
        capture_output=True,
        text=True,
        env=env,
        check=False,
    )
    if res.returncode != 0:
        errs = [ln for ln in res.stdout.splitlines() if ln.startswith("!")]
        raise BuildError(f"TikZ → SVG: xelatex failed ({digest}): {' '.join(errs[:5])}")
    res = subprocess.run(
        ["dvisvgm", "--no-fonts", "--exact-bbox", "-o", str(svg), "fig.xdv"],
        cwd=work,
        capture_output=True,
        text=True,
        env=env,
        check=False,
    )
    if res.returncode != 0 or not svg.exists():
        raise BuildError(f"TikZ → SVG: dvisvgm failed ({digest}): {res.stderr[-500:]}")
    shutil.rmtree(work, ignore_errors=True)
    return svg


def build_html(paths: BuildPaths, doc: Doc) -> dict:
    page_dir = paths.site / doc.site_dir
    if page_dir.exists():
        shutil.rmtree(page_dir)
    page_dir.mkdir(parents=True)
    sidecar = page_dir / "meta.json"
    event = prep_event.of_doc(doc)
    run_pandoc(
        doc,
        "html5",
        page_dir / "fragment.html",
        [
            "--katex",
            "--section-divs",
            "-M",
            "notes_mode=render",
            "-M",
            f"notes_index={paths.index_file}",
            "-M",
            f"notes_out={sidecar}",
            *prep_event.pandoc_args(event),
        ],
    )
    meta = json.loads(sidecar.read_text(encoding="utf-8"))
    if event is not None:
        meta["when"] = event.label
        meta["event_order"] = event.order
    figures = meta.get("figures") or []
    if figures:
        (page_dir / "fig").mkdir()
        for fig in figures:
            svg = compile_tikz(fig.pop("code"), fig["hash"])
            shutil.copy2(svg, page_dir / "fig" / f"{fig['hash']}.svg")
        write_json(sidecar, meta)
    write_preview(page_dir, meta)
    if doc.kind == "prep" and ticket_bank.bank_path(doc.path).exists():
        export_bank(paths, doc, meta, page_dir)
        meta["bank"] = True
    if doc.meta.get("archived") is True:
        meta["archived"] = True
    if not doc.has_pdf:
        meta["pdf"] = False
    return meta


def export_bank(paths: BuildPaths, doc: Doc, meta: dict, page_dir: Path) -> None:
    path = ticket_bank.bank_path(doc.path)
    try:
        data = bank_site_data(paths, doc, meta, page_dir, path)
    except ticket_bank.BankError as e:
        raise BuildError(
            f"{path.relative_to(paths.src).as_posix()}: {e} (details: uv run pipeline/lint.py)"
        ) from e
    write_json(page_dir / "bank.json", data)


def bank_site_data(paths: BuildPaths, doc: Doc, meta: dict, page_dir: Path, path: Path) -> dict:
    notes = json.loads(paths.index_file.read_text(encoding="utf-8"))["labels"].get(doc.course, {})
    own = meta.get("labels") or []
    bank = ticket_bank.load(path)
    labels = ticket_bank.Labels(notes, {e["id"]: e["type"] for e in own})
    errors, _ = ticket_bank.check(bank, doc.week_id, labels)
    if errors:
        raise ticket_bank.BankError("; ".join(errors))
    ast = ticket_bank.snippet_ast(ticket_bank.snippets_markdown(bank), MARKDOWN)
    errors = ticket_bank.check_snippets(ast)
    if errors:
        raise ticket_bank.BankError("; ".join(errors))
    rendered = ticket_bank.split_rendered(render_bank_texts(paths, doc, bank, page_dir), bank)
    return ticket_bank.export(bank, doc.week_id, notes, own, rendered)


def render_bank_texts(paths: BuildPaths, doc: Doc, bank: dict, page_dir: Path) -> str:
    """Render bank snippets with the preparation page so they share its references and typography."""
    tmp = page_dir / f"{doc.week_id}.bank-render.md"
    out = page_dir / f"{doc.week_id}.bank-render.html"
    text = doc.path.read_text(encoding="utf-8").rstrip() + "\n\n" + ticket_bank.snippets_marked(bank)
    tmp.write_text(text, encoding="utf-8")
    try:
        run_pandoc(
            dataclasses.replace(doc, path=tmp),
            "html5",
            out,
            ["--katex", "-M", "notes_mode=render", "-M", f"notes_index={paths.index_file}"],
        )
        return out.read_text(encoding="utf-8")
    finally:
        tmp.unlink(missing_ok=True)
        out.unlink(missing_ok=True)


def write_preview(page_dir: Path, meta: dict) -> None:
    tpl = (TEMPLATES / "preview.html").read_text(encoding="utf-8")
    fragment = (page_dir / "fragment.html").read_text(encoding="utf-8")
    page = (
        tpl.replace("{{title}}", html.escape(meta.get("title") or ""))
        .replace("{{header_line}}", html.escape(meta.get("header_line") or ""))
        .replace("{{macros}}", json.dumps(katex_macros()))
        .replace("{{content}}", fragment)
    )
    (page_dir / "index.html").write_text(page, encoding="utf-8")
