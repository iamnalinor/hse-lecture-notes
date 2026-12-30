"""Discovery, HTML build, catalog export, and linting for HSE legal documents (`legal/`).

Kept separate from course `discover()` so legal documents bypass `build_index` and XeLaTeX PDFs.
"""

from __future__ import annotations

import hashlib
import json
import re
import shutil
from pathlib import Path
from typing import Any

import yaml

from schemas.check import load_yaml, validate

from .common import PREP_IDS, BuildError, BuildPaths, Doc, read_front_matter, run_pandoc
from .html import write_preview

LEGAL_SCOPE = "legal"
MANIFEST = f"{LEGAL_SCOPE}/manifest.yaml"
_RESERVED_SLUGS = {"theory", *PREP_IDS, "glossary", "registry"}
# `![alt](fig/name)` or `<img src="fig/name">`. A link or an address with `fig/` inside is not an image.
_LOCAL_IMAGE_RE = re.compile(
    r"""(?<!\\)!\[(?:\\.|[^\]\\])*\]\(fig/([^\s()]+)\)|(?<!\\)<img\b[^>]*?\ssrc="fig/([^"]+)\""""
)
_ANCHOR_RE = re.compile(r"\{#([a-zA-Z0-9_]+)\b|::: \{\.(?:clause|legal-table) #([a-zA-Z0-9_]+)\b")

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


def manifest_errors(data: object) -> list[str]:
    """Errors of the manifest: its shape (legal-manifest.schema.json), then the links between entries."""
    errors = validate("legal-manifest", data)
    if errors:
        return errors
    assert isinstance(data, dict)
    group_ids = [g["id"] for g in data["groups"]]
    errors += [
        f"groups: duplicate id {i!r}" for i in sorted({i for i in group_ids if group_ids.count(i) > 1})
    ]
    seen: set[str] = set()
    for entry in data["documents"]:
        slug = entry["slug"]
        if slug in _RESERVED_SLUGS:
            errors.append(f"slug {slug!r} collides with a reserved route segment")
        if slug in seen:
            errors.append(f"duplicate slug {slug!r}")
        seen.add(slug)
        if entry["group"] not in group_ids:
            errors.append(f"{slug}: unknown group {entry['group']!r}")
    return errors


def load_legal_manifest(src: Path) -> dict[str, Any]:
    """The checked manifest; raises BuildError naming the file when it is invalid."""
    if not (src / MANIFEST).exists():
        return {"groups": [], "documents": []}
    try:
        data = load_yaml((src / MANIFEST).read_text(encoding="utf-8"))
    except yaml.YAMLError as e:
        raise BuildError(f"{MANIFEST}: not readable as YAML: {e}") from e
    if errors := manifest_errors(data):
        raise BuildError(f"{MANIFEST}: " + "; ".join(errors))
    assert isinstance(data, dict)
    return data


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
    rendered = fragment.read_text(encoding="utf-8")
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
                "title": fm.get("title") or entry["short_title"],
                "official_title": locked.get("official_title") or fm.get("title") or entry["short_title"],
                "summary": entry.get("summary", ""),
                "url": entry["url"],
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


def stored_legal_images(legal_dir: Path, slug: str) -> dict[str, bytes]:
    return {path.name: path.read_bytes() for path in (legal_dir / "assets" / slug).glob("*")}


def legal_asset_problems(slug: str, markdown: str, images: dict[str, bytes]) -> list[str]:
    """Compare the images of a synced document, by file name, with what its Markdown shows.

    The sync names an image after its SHA-1, so a damaged file is found without a separate list of hashes.
    """
    # Every local image by whatever name it is called: one that is not stored is reported, hash or not.
    shown = {a or b for a, b in _LOCAL_IMAGE_RE.findall(markdown)}
    stored = set(images)
    problems = [f"missing image assets/{slug}/{name}" for name in sorted(shown - stored)]
    problems += [f"unused image assets/{slug}/{name}" for name in sorted(stored - shown)]
    problems += [
        f"damaged image assets/{slug}/{name}"
        for name in sorted(shown & stored)
        if hashlib.sha1(images[name]).hexdigest()[:12] != name.partition(".")[0]
    ]
    return problems


def legal_reference_problems(text: str) -> list[str]:
    """Repeated anchors and footnotes without a pair in the Markdown of a document."""
    problems: list[str] = []
    seen_ids: set[str] = set()
    for a, b in _ANCHOR_RE.findall(text):
        aid = a or b
        if aid in seen_ids:
            problems.append(f"duplicate anchor #{aid}")
        seen_ids.add(aid)
    definition = re.compile(r"^\[\^([^\]]+)\]:", flags=re.MULTILINE)
    defined_fns = set(definition.findall(text))
    referenced_fns = set(re.findall(r"\[\^([^\]]+)\]", definition.sub("", text)))
    problems += [f"undefined footnote reference [^{fn_id}]" for fn_id in sorted(referenced_fns - defined_fns)]
    problems += [
        f"unreferenced footnote definition [^{fn_id}]" for fn_id in sorted(defined_fns - referenced_fns)
    ]
    return problems


def lint_legal(src: Path, rep: Any, wanted: set[Path] | None = None) -> set[Path]:
    """Validate legal/ manifest, lockfile, and anchor and footnote hygiene of the synced documents.

    The manifest and the lockfile are about every document, so either of them selects all. Returns the checked files.
    """
    manifest_path = src / MANIFEST
    if not manifest_path.exists():
        return set()
    legal_dir = (src / LEGAL_SCOPE).resolve()
    if wanted and not any(p.is_relative_to(legal_dir) for p in wanted):
        return set()
    shared = {manifest_path.resolve(), legal_dir / "lock.json"}
    if wanted and wanted & shared:
        wanted = None
    checked = set(shared)
    try:
        data = load_yaml(manifest_path.read_text(encoding="utf-8"))
    except yaml.YAMLError as e:
        rep.err(MANIFEST, f"not readable as YAML: {e}")
        return checked
    if errors := manifest_errors(data):
        for e in errors:
            rep.err(MANIFEST, e)
        return checked
    assert isinstance(data, dict)
    lock_docs: dict[str, Any] = load_legal_lock(src).get("documents", {})
    for entry in data["documents"]:
        slug = entry["slug"]
        md_path = src / LEGAL_SCOPE / f"{slug}.md"
        if wanted and md_path.resolve() not in wanted:
            continue
        checked.add(md_path.resolve())
        rel = f"{LEGAL_SCOPE}/{slug}.md"
        if not md_path.exists():
            rep.err(rel, "missing synced Markdown file (run pipeline/sync_legal.py --update)")
            continue
        if slug not in lock_docs:
            rep.err("legal/lock.json", f"missing lock entry for {slug!r}")
        text = md_path.read_text(encoding="utf-8")
        for problem in legal_asset_problems(slug, text, stored_legal_images(src / LEGAL_SCOPE, slug)):
            rep.err(rel, f"{problem} (run pipeline/sync_legal.py --update)")
        for problem in legal_reference_problems(text):
            rep.err(rel, problem)
    return checked
