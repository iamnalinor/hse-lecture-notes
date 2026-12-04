"""Discovery, HTML build, catalog export, and linting for HSE legal documents (`legal/`).

Kept separate from course `discover()` so legal documents bypass `build_index` and XeLaTeX PDFs.
"""

from __future__ import annotations

import json
import re
import shutil
from pathlib import Path
from typing import Any

import yaml

from .common import COURSE_DOCS, PREP_IDS, BuildPaths, Doc, read_front_matter, run_pandoc
from .html import write_preview

LEGAL_SCOPE = "legal"
_SLUG_RE = re.compile(r"^[a-z][a-z0-9_]*$")
_RESERVED_SLUGS = {*COURSE_DOCS, *PREP_IDS, "glossary", "registry"}
_ANCHOR_RE = re.compile(r"\{#([a-zA-Z0-9_]+)\b|::: \{\.(?:clause|legal-table) #([a-zA-Z0-9_]+)\b")
_APPROVAL_DETAILS = re.compile(r'<details class="legal-approval">.*?</details>\s*', re.DOTALL)

# The source Markdown keeps printed addresses. In the reader, link the exact adjacent phrase.
_CONTEXT_LINKS = {
    "plagiarism_ai": (("корпоративном сайте (портале) НИУ ВШЭ", "http://www.hse.ru"),),
    "academic_leave": (
        ("справочнике образовательной программы", "https://www.hse.ru/studyspravka/knowledge/album"),
    ),
    "reinstatement": (("единый личный кабинет", "http://lk.hse.ru"),),
}


def _contextual_links(html: str, slug: str) -> str:
    for label, url in _CONTEXT_LINKS.get(slug, ()):
        words = r"\s+".join(map(re.escape, label.split()))
        address = re.escape(url)
        link = rf'<a\s+href="{address}/?"(?: class="uri")?>{address}</a>'
        html = re.sub(
            rf"({words})\s+(?:\({link}\)|{link})",
            rf'<a href="{url}">\g<1></a>',
            html,
        )
    return html


def load_legal_manifest(src: Path) -> dict[str, Any]:
    path = src / LEGAL_SCOPE / "manifest.yaml"
    if not path.exists():
        return {"groups": [], "documents": []}
    return yaml.safe_load(path.read_text(encoding="utf-8")) or {"groups": [], "documents": []}


def load_legal_lock(src: Path) -> dict[str, Any]:
    path = src / LEGAL_SCOPE / "lock.json"
    if not path.exists():
        return {"documents": {}}
    return json.loads(path.read_text(encoding="utf-8"))


def discover_legal(src: Path) -> list[Doc]:
    """Return legal documents in manifest order."""
    manifest = load_legal_manifest(src)
    docs: list[Doc] = []
    for entry in manifest.get("documents", []):
        slug = str(entry["slug"])
        path = src / LEGAL_SCOPE / f"{slug}.md"
        if not path.exists():
            continue
        meta = read_front_matter(path)
        docs.append(Doc(path, LEGAL_SCOPE, LEGAL_SCOPE, slug, meta, src))
    return docs


def build_legal_html(paths: BuildPaths, doc: Doc) -> dict[str, Any]:
    """Compile one `legal/<slug>.md` to `site-data/legal/<slug>/{fragment.html,meta.json}`."""
    page_dir = paths.site / LEGAL_SCOPE / doc.week_id
    if page_dir.exists():
        shutil.rmtree(page_dir)
    page_dir.mkdir(parents=True)
    sidecar = page_dir / "meta.json"
    fragment = page_dir / "fragment.html"
    run_pandoc(
        doc,
        "html5",
        fragment,
        [
            "--section-divs",
            "--mathml",
            "-M",
            "notes_mode=render",
            "-M",
            f"notes_out={sidecar}",
        ],
    )
    # Keep the approval text in the source snapshot for fidelity checks. The site
    # shares this fragment between the reader, search and its static HTML fallback.
    rendered = _APPROVAL_DETAILS.sub("", fragment.read_text(encoding="utf-8"))
    fragment.write_text(_contextual_links(rendered, doc.week_id), encoding="utf-8")
    meta = json.loads(sidecar.read_text(encoding="utf-8"))
    assets_src = paths.src / LEGAL_SCOPE / "assets" / doc.week_id
    if assets_src.is_dir():
        fig_dir = page_dir / "fig"
        fig_dir.mkdir(exist_ok=True)
        for asset in sorted(assets_src.iterdir()):
            if asset.is_file():
                shutil.copy2(asset, fig_dir / asset.name)
    write_preview(page_dir, meta)
    return meta


def legal_catalog_data(src: Path) -> dict[str, Any]:
    """Build catalog metadata for `courses.json -> legal`."""
    manifest = load_legal_manifest(src)
    lock_docs: dict[str, Any] = load_legal_lock(src).get("documents", {})
    groups = [{"id": g["id"], "title": g["title"]} for g in manifest.get("groups", [])]
    documents: list[dict[str, Any]] = []
    for entry in manifest.get("documents", []):
        slug = str(entry["slug"])
        md_path = src / LEGAL_SCOPE / f"{slug}.md"
        if not md_path.exists():
            continue
        fm = read_front_matter(md_path)
        locked = lock_docs.get(slug, {})
        documents.append(
            {
                "slug": slug,
                "group": entry["group"],
                "short_title": entry["short_title"],
                "official_title": locked.get("official_title") or fm.get("title") or entry["short_title"],
                "summary": entry.get("summary", ""),
                "hse_url": entry["hse_url"],
                "adopted_date": locked.get("adopted_date") or fm.get("adopted_date"),
                "effective_date": locked.get("effective_date") or fm.get("effective_date"),
                "last_amendment_date": locked.get("last_amendment_date") or fm.get("last_amendment_date"),
                "status": locked.get("status") or fm.get("status") or "active",
                "scope_note": locked.get("scope_note") or fm.get("scope_note") or "",
                "aliases": list(entry.get("aliases") or []),
                "external_appendices": list(locked.get("external_appendices") or []),
            }
        )
    return {"groups": groups, "documents": documents}


def lint_legal(src: Path, rep: Any, wanted: set[Path] | None = None) -> None:
    """Validate legal/ manifest, lockfile, slug hygiene, and anchor uniqueness."""
    manifest_path = src / LEGAL_SCOPE / "manifest.yaml"
    if not manifest_path.exists():
        return
    manifest = load_legal_manifest(src)
    lock_docs: dict[str, Any] = load_legal_lock(src).get("documents", {})
    group_ids = {g["id"] for g in manifest.get("groups", [])}
    seen_slugs: set[str] = set()
    for entry in manifest.get("documents", []):
        slug = str(entry.get("slug") or "")
        md_path = src / LEGAL_SCOPE / f"{slug}.md"
        if wanted and md_path.resolve() not in wanted and manifest_path.resolve() not in wanted:
            continue
        rel = f"{LEGAL_SCOPE}/{slug}.md"
        if not _SLUG_RE.fullmatch(slug):
            rep.err("legal/manifest.yaml", f"invalid slug {slug!r} (use lowercase snake_case)")
        if slug in _RESERVED_SLUGS:
            rep.err("legal/manifest.yaml", f"slug {slug!r} collides with a reserved route segment")
        if slug in seen_slugs:
            rep.err("legal/manifest.yaml", f"duplicate slug {slug!r}")
        seen_slugs.add(slug)
        if entry.get("group") not in group_ids:
            rep.err("legal/manifest.yaml", f"{slug}: unknown group {entry.get('group')!r}")
        for key in ("short_title", "hse_url"):
            if not isinstance(entry.get(key), str) or not entry[key].strip():
                rep.err("legal/manifest.yaml", f"{slug}: {key} must be a non-empty string")
        if not md_path.exists():
            rep.err(rel, "missing synced Markdown file (run scripts/sync_legal.py --update)")
            continue
        if slug not in lock_docs:
            rep.err("legal/lock.json", f"missing lock entry for {slug!r}")
        text = md_path.read_text(encoding="utf-8")
        seen_ids: set[str] = set()
        for a, b in _ANCHOR_RE.findall(text):
            aid = a or b
            if aid in seen_ids:
                rep.err(rel, f"duplicate anchor #{aid}")
            seen_ids.add(aid)
        definition = re.compile(r"^\[\^([^\]]+)\]:", flags=re.MULTILINE)
        defined_fns = set(definition.findall(text))
        referenced_fns = set(re.findall(r"\[\^([^\]]+)\]", definition.sub("", text)))
        for fn_id in sorted(referenced_fns - defined_fns):
            rep.err(rel, f"undefined footnote reference [^{fn_id}]")
        for fn_id in sorted(defined_fns - referenced_fns):
            rep.err(rel, f"unreferenced footnote definition [^{fn_id}]")
