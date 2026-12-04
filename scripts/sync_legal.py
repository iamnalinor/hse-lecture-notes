#!/usr/bin/env python3
"""Sync official HSE legal documents from hse.ru/docs/*.html into legal/*.md.

Usage:
  uv run python scripts/sync_legal.py --check
  uv run python scripts/sync_legal.py --update [--force] [--only popatkus] [--report report.md]
"""

from __future__ import annotations

import argparse
import dataclasses
import hashlib
import json
import re
import subprocess
import sys
from pathlib import Path
from typing import Any

import pypandoc
import yaml

sys.path.insert(0, str(Path(__file__).resolve().parent))
from legal_sync.docx_to_md import ConvertedDocx, convert_docx_bytes, escape_pandoc_text
from legal_sync.fidelity import verify_word_fidelity
from legal_sync.hse_page import AppendixLink, HsePageInfo, fetch_bytes, parse_hse_page
from notes_build.common import LEGAL_MARKDOWN

ROOT = Path(__file__).resolve().parent.parent
LEGAL_DIR = ROOT / "legal"
MANIFEST_PATH = LEGAL_DIR / "manifest.yaml"
LOCK_PATH = LEGAL_DIR / "lock.json"
ASSETS_DIR = LEGAL_DIR / "assets"
CONVERTER_INPUTS = [Path(__file__), *sorted(Path(__file__).with_name("legal_sync").glob("*.py"))]


@dataclasses.dataclass
class SyncChange:
    slug: str
    short_title: str
    reason: str
    url: str
    status: str
    effective_date: str | None
    last_amendment_date: str | None
    amendments: list[dict[str, Any]]


def sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def _generator_hash(entry: dict[str, Any]) -> str:
    inputs = [sha256_bytes(path.read_bytes()) for path in CONVERTER_INPUTS]
    return sha256_bytes(json.dumps([entry, inputs], sort_keys=True).encode())


def load_manifest(path: Path = MANIFEST_PATH) -> dict[str, Any]:
    return yaml.safe_load(path.read_text(encoding="utf-8")) or {}


def load_lock(path: Path = LOCK_PATH) -> dict[str, Any]:
    if not path.exists():
        return {"documents": {}}
    return json.loads(path.read_text(encoding="utf-8"))


def save_lock(lock: dict[str, Any], path: Path = LOCK_PATH) -> None:
    path.write_text(json.dumps(lock, ensure_ascii=False, indent=2, sort_keys=True) + "\n", encoding="utf-8")


def _select_included_appendices(page: HsePageInfo, include_nums: list[int]) -> list[AppendixLink]:
    if not include_nums:
        return []
    by_num = {a.number: a for a in page.appendices if a.number is not None}
    selected: list[AppendixLink] = []
    for n in include_nums:
        if n not in by_num:
            raise ValueError(f"Appendix {n} not found on {page.url}")
        selected.append(by_num[n])
    return selected


def _render_pandoc_html(markdown_text: str) -> str:
    return subprocess.check_output(
        [pypandoc.get_pandoc_path(), "-f", LEGAL_MARKDOWN, "-t", "html5", "--section-divs", "--mathml"],
        input=markdown_text,
        text=True,
        encoding="utf-8",
    )


def _legal_title(title: str) -> str:
    title = title.replace(
        "Федерального государственного автономного образовательного учреждения высшего образования "
        "«Национальный исследовательский университет «Высшая школа экономики»»",
        "НИУ ВШЭ",
    )
    return re.sub(
        r"национальн(?:ый|ого|ому|ым|ом)\s+исследовательск(?:ий|ого|ому|им|ом)\s+"
        r'университет(?:а|у|ом|е)?\s+[«"]высшая\s+школа\s+экономики[»"]',
        "НИУ ВШЭ",
        title,
        flags=re.IGNORECASE,
    )


def build_legal_markdown(
    entry: dict[str, Any],
    page: HsePageInfo,
    main_conv: ConvertedDocx,
    app_convs: list[tuple[AppendixLink, ConvertedDocx]],
) -> str:
    """Assemble final deterministic Markdown file with YAML front matter."""
    fm: dict[str, Any] = {
        "title": _legal_title(page.official_title or entry["short_title"]),
        "short_title": entry["short_title"],
        "slug": entry["slug"],
        "group": entry["group"],
        "url": page.url,
    }
    if page.effective_date:
        fm["date"] = page.last_amendment_date or page.effective_date
        fm["effective_date"] = page.effective_date
    elif page.adopted_date:
        fm["date"] = page.adopted_date
    if page.adopted_date:
        fm["adopted_date"] = page.adopted_date
    if page.last_amendment_date:
        fm["last_amendment_date"] = page.last_amendment_date
    if page.scope_note:
        fm["scope_note"] = page.scope_note
    if page.status != "active":
        fm["status"] = page.status
    fm_yaml = yaml.safe_dump(fm, allow_unicode=True, sort_keys=False, width=1000).strip()
    parts = [f"---\n{fm_yaml}\n---", main_conv.markdown]

    for app, conv in app_convs:
        num = app.number if app.number is not None else 0
        heading = f"Приложение {num}" if conv.appendix_title_in_body else escape_pandoc_text(app.title)
        parts.append(f"## {heading}{conv.merged_title_suffix} {{#app_{num}}}")
        parts.append(conv.markdown)

    return "\n\n".join(p.strip() for p in parts if p.strip()) + "\n"


def _write_assets(slug: str, convs: list[ConvertedDocx]) -> None:
    all_assets = {a.filename: a.data for c in convs for a in c.assets}
    target_dir = ASSETS_DIR / slug
    if not all_assets:
        if target_dir.exists():
            for existing in target_dir.iterdir():
                existing.unlink()
            target_dir.rmdir()
        return
    target_dir.mkdir(parents=True, exist_ok=True)
    for existing in target_dir.iterdir():
        if existing.name not in all_assets:
            existing.unlink()
    for fname, raw in sorted(all_assets.items()):
        (target_dir / fname).write_bytes(raw)


def _lock_record(
    entry: dict[str, Any],
    page: HsePageInfo,
    main_sha: str,
    included_shas: dict[str, str],
) -> dict[str, Any]:
    include_set = set(entry.get("include_appendices") or [])
    external_appendices = [
        {"number": a.number, "title": a.title, "url": a.url, "size": a.size}
        for a in page.appendices
        if a.number not in include_set
    ]
    return {
        "url": page.url,
        "official_title": page.official_title,
        "download_url": page.download_url,
        "docx_sha256": main_sha,
        "generator_sha256": _generator_hash(entry),
        "included_appendices_sha256": included_shas,
        "adopted_date": page.adopted_date,
        "effective_date": page.effective_date,
        "last_amendment_date": page.last_amendment_date,
        "status": page.status,
        "scope_note": page.scope_note,
        "amendments": [dataclasses.asdict(a) for a in page.amendments],
        "external_appendices": external_appendices,
    }


def sync_one(
    entry: dict[str, Any],
    prev_lock: dict[str, Any] | None,
    *,
    update: bool,
    force: bool,
) -> tuple[dict[str, Any], SyncChange | None]:
    slug: str = entry["slug"]
    page_html = fetch_bytes(entry["url"]).decode("utf-8", "replace")
    page = parse_hse_page(entry["url"], page_html)

    main_bytes = fetch_bytes(page.download_url)
    main_sha = sha256_bytes(main_bytes)

    included_links = _select_included_appendices(page, list(entry.get("include_appendices") or []))
    app_bytes_list: list[tuple[AppendixLink, bytes]] = []
    included_shas: dict[str, str] = {}
    for app in included_links:
        raw = fetch_bytes(app.url)
        app_bytes_list.append((app, raw))
        included_shas[str(app.number)] = sha256_bytes(raw)

    new_record = _lock_record(entry, page, main_sha, included_shas)
    md_path = LEGAL_DIR / f"{slug}.md"

    changed_reasons: list[str] = []
    if prev_lock is None or not md_path.exists():
        changed_reasons.append("initial sync")
    else:
        if prev_lock.get("docx_sha256") != main_sha:
            changed_reasons.append("main .docx updated")
        if prev_lock.get("included_appendices_sha256") != included_shas:
            changed_reasons.append("included appendices updated")
        if prev_lock.get("status") != page.status:
            changed_reasons.append(f"status changed to {page.status}")
        if prev_lock.get("generator_sha256") != new_record["generator_sha256"]:
            changed_reasons.append("manifest or converter updated")
        status_and_hashes = {"status", "docx_sha256", "included_appendices_sha256", "generator_sha256"}
        if any(
            prev_lock.get(key) != value for key, value in new_record.items() if key not in status_and_hashes
        ):
            changed_reasons.append("source metadata updated")
        if prev_lock.get("markdown_sha256") != sha256_bytes(md_path.read_bytes()):
            changed_reasons.append("generated Markdown changed")

    if prev_lock is not None and "markdown_sha256" in prev_lock:
        new_record["markdown_sha256"] = prev_lock["markdown_sha256"]

    needs_write = force or bool(changed_reasons)
    if update and needs_write:
        main_conv = convert_docx_bytes(main_bytes, id_prefix="", fn_prefix="fn")
        app_convs: list[tuple[AppendixLink, ConvertedDocx]] = []
        for app, raw in app_bytes_list:
            n = app.number if app.number is not None else 0
            app_convs.append(
                (
                    app,
                    convert_docx_bytes(
                        raw,
                        id_prefix=f"app_{n}_",
                        fn_prefix=f"app{n}_fn",
                        heading_base_level=3,
                        skip_title=app.title,
                    ),
                )
            )

        md_text = build_legal_markdown(entry, page, main_conv, app_convs)
        rendered_html = _render_pandoc_html(md_text)
        missing = verify_word_fidelity(
            [main_bytes, *(raw for _, raw in app_bytes_list)],
            rendered_html,
            omitted_texts=[
                *main_conv.approval_lines,
                *(line for _, conv in app_convs for line in conv.approval_lines),
            ],
        )
        if missing:
            sample = ", ".join(f"{tok}(-{cnt})" for tok, cnt in missing[:15])
            raise RuntimeError(
                f"{slug}: word-fidelity check failed ({len(missing)} missing tokens): {sample}"
            )

        md_bytes = md_text.encode("utf-8")
        md_path.write_bytes(md_bytes)
        new_record["markdown_sha256"] = sha256_bytes(md_bytes)
        _write_assets(slug, [main_conv, *(c for _, c in app_convs)])

    change = (
        SyncChange(
            slug=slug,
            short_title=entry["short_title"],
            reason=", ".join(changed_reasons) if changed_reasons else "forced regeneration",
            url=page.url,
            status=page.status,
            effective_date=page.effective_date,
            last_amendment_date=page.last_amendment_date,
            amendments=new_record["amendments"],
        )
        if needs_write
        else None
    )
    return new_record, change


def format_report(
    changes: list[SyncChange],
    expired: list[str],
    errors: list[tuple[str, str]] | None = None,
) -> str:
    lines = ["## Обновление документов ВШЭ", ""]
    if errors:
        lines.append("> [!CAUTION]")
        lines.append("> Ошибки синхронизации:")
        for slug, message in errors:
            lines.append(f"> - `{slug}`: {message}")
        lines.append("")
    if expired:
        lines.append("> [!WARNING]")
        lines.append(
            "> Документы со статусом «утратил силу» на hse.ru: " + ", ".join(f"`{s}`" for s in expired)
        )
        lines.append("")
    if not changes:
        lines.append("Проверка завершена не полностью." if errors else "Изменений не обнаружено.")
        return "\n".join(lines) + "\n"
    for ch in changes:
        rev = f", ред. от {ch.last_amendment_date}" if ch.last_amendment_date else ""
        eff = f"вступил в силу {ch.effective_date}" if ch.effective_date else ""
        meta = f" ({eff}{rev})" if (eff or rev) else ""
        lines.append(
            f"- **{ch.short_title}** (`legal/{ch.slug}.md`){meta} — {ch.reason} · [hse.ru]({ch.url})"
        )
    return "\n".join(lines) + "\n"


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    mode = ap.add_mutually_exclusive_group(required=True)
    mode.add_argument(
        "--check", action="store_true", help="Check for upstream changes without writing files."
    )
    mode.add_argument(
        "--update", action="store_true", help="Download and regenerate changed legal/*.md files."
    )
    ap.add_argument(
        "--force", action="store_true", help="Regenerate selected documents even if SHA-256 matches."
    )
    ap.add_argument("--only", nargs="*", help="Limit to specific document slugs.")
    ap.add_argument("--report", type=Path, default=None, help="Write Markdown summary report to this file.")
    args = ap.parse_args()

    manifest = load_manifest()
    lock = load_lock()
    lock_docs: dict[str, Any] = lock.setdefault("documents", {})
    only = set(args.only or [])
    entries = manifest.get("documents", [])
    if unknown := only - {entry["slug"] for entry in entries}:
        ap.error(f"unknown document slugs: {', '.join(sorted(unknown))}")

    changes: list[SyncChange] = []
    expired: list[str] = []
    errors: list[tuple[str, str]] = []

    for entry in entries:
        slug = entry["slug"]
        if only and slug not in only:
            continue
        try:
            new_rec, change = sync_one(entry, lock_docs.get(slug), update=args.update, force=args.force)
        except Exception as exc:
            errors.append((slug, str(exc)))
            print(f"ERROR   {slug}: {exc}", file=sys.stderr)
            continue
        if new_rec["status"] != "active":
            expired.append(slug)
        if change is not None:
            changes.append(change)
            print(f"CHANGED {slug}: {change.reason}")
        else:
            print(f"ok      {slug}")
        if args.update:
            lock_docs[slug] = new_rec

    if args.update:
        save_lock(lock)

    report = format_report(changes, expired, errors)
    if args.report:
        args.report.write_text(report, encoding="utf-8")

    if errors:
        return 1
    if args.check and changes:
        return 2
    return 1 if expired and args.check else 0


if __name__ == "__main__":
    sys.exit(main())
