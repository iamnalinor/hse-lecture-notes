#!/usr/bin/env python3
"""Sync official HSE legal documents from hse.ru/docs/*.html into content/legal/*.md.

Usage:
  uv run python pipeline/sync_legal.py --check
  uv run python pipeline/sync_legal.py --update [--force] [--only popatkus] [--report report.md]
      [--failed failed.txt]

Exit codes: 0 — done, 1 — at least one document failed (the others are still processed), 2 — `--check`
found documents that `--update` would change.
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
from notes_build.legal import (
    legal_asset_problems,
    legal_reference_problems,
    load_legal_manifest,
    stored_legal_images,
)

ROOT = Path(__file__).resolve().parent.parent
LEGAL_DIR = ROOT / "content" / "legal"
LOCK_PATH = LEGAL_DIR / "lock.json"
ASSETS_DIR = LEGAL_DIR / "assets"
TITLE_FORMAT_PATH = LEGAL_DIR / "title-format.json"
TITLE_FORMAT = json.loads(TITLE_FORMAT_PATH.read_text(encoding="utf-8"))
TITLE_PATTERN = re.compile(TITLE_FORMAT["pattern"], flags=re.IGNORECASE)
CONVERTER_INPUTS = [
    Path(__file__),
    *sorted(Path(__file__).with_name("legal_sync").glob("*.py")),
    TITLE_FORMAT_PATH,
]


CONVERTER_CHANGED = "manifest or converter updated"
# The log is in English, the report goes to the description of a pull request in Russian.
REPORT_REASONS = {
    "initial sync": "добавлен",
    "main .docx updated": "обновлен основной файл",
    "included appendices updated": "обновлены приложения",
    "status changed to active": "статус изменен на «действует»",
    "status changed to expired": "статус изменен на «утратил силу»",
    CONVERTER_CHANGED: "изменена обработка документа",
    "source metadata updated": "обновлены сведения на странице",
    "generated Markdown changed": "восстановлен текст",
    "generated assets changed": "восстановлены изображения",
    "forced regeneration": "собран заново вручную",
}


@dataclasses.dataclass
class SyncChange:
    slug: str
    short_title: str
    reason: str
    url: str
    status: str | None
    effective_date: str | None
    last_amendment_date: str | None
    amendments: list[dict[str, Any]]


class DocumentWriteError(Exception):
    """The files of a document may be half replaced, so nothing on disk may be published."""


def sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def _generator_hash(entry: dict[str, Any]) -> str:
    inputs = [sha256_bytes(path.read_bytes()) for path in CONVERTER_INPUTS]
    return sha256_bytes(json.dumps([entry, inputs], sort_keys=True).encode())


def load_manifest() -> dict[str, Any]:
    return load_legal_manifest(LEGAL_DIR.parent)


def load_lock(path: Path = LOCK_PATH) -> dict[str, Any]:
    if not path.exists():
        return {"documents": {}}
    return json.loads(path.read_text(encoding="utf-8"))


def save_lock(lock: dict[str, Any], path: Path = LOCK_PATH) -> None:
    data = json.dumps(lock, ensure_ascii=False, indent=2, sort_keys=True) + "\n"
    _replace_file(path, data.encode("utf-8"))


def _select_included_appendices(page: HsePageInfo, include_nums: list[int]) -> list[AppendixLink]:
    if not include_nums:
        return []
    selected: list[AppendixLink] = []
    for n in include_nums:
        matches = [a for a in page.appendices if a.number == n]
        if not matches:
            raise ValueError(f"Appendix {n} not found on {page.url}")
        if len(matches) > 1:
            raise ValueError(f"Appendix {n} is listed {len(matches)} times on {page.url}")
        selected.append(matches[0])
    return selected


def _render_pandoc_html(markdown_text: str) -> str:
    return subprocess.check_output(
        [pypandoc.get_pandoc_path(), "-f", LEGAL_MARKDOWN, "-t", "html5", "--section-divs", "--mathml"],
        input=markdown_text,
        text=True,
        encoding="utf-8",
    )


def _legal_title(title: str) -> str:
    return TITLE_PATTERN.sub(TITLE_FORMAT["replacement"], title)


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
    # The page prints the title itself, so links to headings that repeat it lead to the start of the text.
    parts = [f"---\n{fm_yaml}\n---", main_conv.merged_title_suffix, main_conv.markdown]

    for app, conv in app_convs:
        num = app.number if app.number is not None else 0
        heading = f"Приложение {num}" if conv.appendix_title_in_body else escape_pandoc_text(app.title)
        parts.append(f"## {heading}{conv.merged_title_suffix} {{#app_{num}}}")
        parts.append(conv.markdown)

    return "\n\n".join(p.strip() for p in parts if p.strip()) + "\n"


def _generated_files(slug: str) -> dict[Path, bytes]:
    """What the site publishes for a document: its Markdown and images."""
    paths = [LEGAL_DIR / f"{slug}.md", *(ASSETS_DIR / slug).glob("*")]
    return {path: path.read_bytes() for path in paths if path.exists()}


def _replace_file(path: Path, data: bytes) -> None:
    temporary = path.with_name(f".{path.name}.tmp")
    try:
        temporary.write_bytes(data)
        temporary.replace(path)
    finally:
        temporary.unlink(missing_ok=True)


def _write_document(slug: str, markdown: bytes, assets: dict[str, bytes]) -> None:
    """Write images before the Markdown that shows them and drop old images last.

    An interrupted write leaves either document complete; the next sync finishes the rest.
    """
    target_dir = ASSETS_DIR / slug
    if assets:
        target_dir.mkdir(parents=True, exist_ok=True)
    for fname, raw in sorted(assets.items()):
        _replace_file(target_dir / fname, raw)
    _replace_file(LEGAL_DIR / f"{slug}.md", markdown)
    if target_dir.exists():
        for existing in target_dir.iterdir():
            if existing.name not in assets:
                existing.unlink()
        if not assets:
            target_dir.rmdir()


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


def _change_reasons(prev_lock: dict[str, Any] | None, record: dict[str, Any], md_path: Path) -> list[str]:
    """Why the document has to be generated again, judging by the lock and the files on disk."""
    if prev_lock is None or not md_path.exists():
        return ["initial sync"]
    reasons: list[str] = []
    if prev_lock.get("docx_sha256") != record["docx_sha256"]:
        reasons.append("main .docx updated")
    if prev_lock.get("included_appendices_sha256") != record["included_appendices_sha256"]:
        reasons.append("included appendices updated")
    if prev_lock.get("status") != record["status"]:
        reasons.append(f"status changed to {record['status']}")
    if prev_lock.get("generator_sha256") != record["generator_sha256"]:
        reasons.append(CONVERTER_CHANGED)
    status_and_hashes = {"status", "docx_sha256", "included_appendices_sha256", "generator_sha256"}
    if any(prev_lock.get(key) != value for key, value in record.items() if key not in status_and_hashes):
        reasons.append("source metadata updated")
    if prev_lock.get("markdown_sha256") != sha256_bytes(md_path.read_bytes()):
        reasons.append("generated Markdown changed")
    slug = md_path.stem
    images = stored_legal_images(LEGAL_DIR, slug)
    if legal_asset_problems(slug, md_path.read_text(encoding="utf-8"), images):
        reasons.append("generated assets changed")
    return reasons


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
    if page.status is None:
        page = dataclasses.replace(page, status=(prev_lock or {}).get("status", "active"))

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

    changed_reasons = _change_reasons(prev_lock, new_record, md_path)
    if prev_lock is not None and "markdown_sha256" in prev_lock:
        new_record["markdown_sha256"] = prev_lock["markdown_sha256"]

    if not changed_reasons:
        # Every document is converted: a dependency outside `CONVERTER_INPUTS` may change the result too.
        changed_reasons.append("forced regeneration" if force else CONVERTER_CHANGED)
    converter_only = changed_reasons == [CONVERTER_CHANGED] and not force
    # Stamps use the full name of the university or the short one.
    titles = (page.official_title, _legal_title(page.official_title))
    main_conv = convert_docx_bytes(main_bytes, document_title=page.official_title, parent_titles=titles)
    app_convs: list[tuple[AppendixLink, ConvertedDocx]] = []
    for app, raw in app_bytes_list:
        n = app.number if app.number is not None else 0
        app_convs.append(
            (
                app,
                convert_docx_bytes(
                    raw,
                    appendix_number=n,
                    heading_base_level=3,
                    skip_title=app.title,
                    parent_titles=titles,
                ),
            )
        )

    if not all(conv.markdown for conv in (main_conv, *(conv for _, conv in app_convs))):
        raise RuntimeError("a source has no text besides its title and requisites")

    md_text = build_legal_markdown(entry, page, main_conv, app_convs)
    # The linter would stop the publication of every document because of this one.
    assets = {a.filename: a.data for c in [main_conv, *(c for _, c in app_convs)] for a in c.assets}
    if problems := legal_reference_problems(md_text) + legal_asset_problems(slug, md_text, assets):
        raise RuntimeError("; ".join(problems))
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
        raise RuntimeError(f"word-fidelity check failed ({len(missing)} missing tokens): {sample}")

    md_bytes = md_text.encode("utf-8")
    if converter_only and prev_lock is not None:
        generated = {ASSETS_DIR / slug / name: data for name, data in assets.items()}
        generated[md_path] = md_bytes
        if generated == _generated_files(slug):
            return prev_lock, None
    if update:
        try:
            _write_document(slug, md_bytes, assets)
        except OSError as exc:
            raise DocumentWriteError(f"{slug}: {exc}") from exc
        new_record["markdown_sha256"] = sha256_bytes(md_bytes)

    change = SyncChange(
        slug=slug,
        short_title=entry["short_title"],
        reason=", ".join(changed_reasons),
        url=page.url,
        status=page.status,
        effective_date=page.effective_date,
        last_amendment_date=page.last_amendment_date,
        amendments=new_record["amendments"],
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
            "> Документы со статусом `утратил силу` на hse.ru: " + ", ".join(f"`{s}`" for s in expired)
        )
        lines.append("")
    if not changes:
        lines.append("Проверка завершена не полностью." if errors else "Изменений не обнаружено.")
        return "\n".join(lines) + "\n"
    lines.extend(["После публикации на сайте и в поиске чата появятся обновлённые редакции документов.", ""])
    for ch in changes:
        rev = f", ред. от {ch.last_amendment_date}" if ch.last_amendment_date else ""
        eff = f"вступил в силу {ch.effective_date}" if ch.effective_date else ""
        meta = f" ({eff}{rev})" if (eff or rev) else ""
        reason = ", ".join(REPORT_REASONS.get(part, part) for part in ch.reason.split(", "))
        lines.append(
            f"- **{ch.short_title}** (`content/legal/{ch.slug}.md`){meta} — {reason} · [hse.ru]({ch.url})"
        )
    return "\n".join(lines) + "\n"


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    mode = ap.add_mutually_exclusive_group(required=True)
    mode.add_argument(
        "--check", action="store_true", help="Check for upstream changes without writing files."
    )
    mode.add_argument(
        "--update", action="store_true", help="Download and regenerate changed content/legal/*.md files."
    )
    ap.add_argument(
        "--force", action="store_true", help="Regenerate selected documents even if SHA-256 matches."
    )
    ap.add_argument("--only", nargs="*", help="Limit to specific document slugs.")
    ap.add_argument("--report", type=Path, default=None, help="Write Markdown summary report to this file.")
    ap.add_argument(
        "--failed", type=Path, default=None, help="Write the slugs of failed documents here, one per line."
    )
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
        except DocumentWriteError:
            # Without a report the workflow publishes nothing.
            raise
        except Exception as exc:
            errors.append((slug, str(exc)))
            print(f"ERROR   {slug}: {exc}", file=sys.stderr)
            continue
        if new_rec["status"] != "active":
            expired.append(slug)
            print(f"EXPIRED {slug}: hse.ru marks the document as no longer in force")
        if change is not None:
            changes.append(change)
            print(f"CHANGED {slug}: {change.reason}")
        else:
            print(f"ok      {slug}")
        if args.update:
            lock_docs[slug] = new_rec

    if args.update and changes:
        save_lock(lock)

    if args.failed:
        args.failed.write_text("".join(f"{slug}\n" for slug, _ in errors), encoding="utf-8")
    report = format_report(changes, expired, errors)
    if args.report:
        _replace_file(args.report, report.encode("utf-8"))

    if errors:
        return 1
    return 2 if args.check and changes else 0


if __name__ == "__main__":
    sys.exit(main())
