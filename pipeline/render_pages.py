"""Render PDF pages to PNG and print the output paths.

uv run pipeline/render_pages.py <pdf> --pages 1-3 --dpi 110 --out /tmp/pages
"""

import argparse
import re
from pathlib import Path

import pymupdf


class _Arguments(argparse.Namespace):
    pdf: Path
    pages: str | None
    dpi: int
    out: Path | None


def parse_pages(spec: str | None, n: int) -> list[int]:
    """Return zero-based page numbers. The end of a range may be past the last page, its start may not."""
    if not spec:
        return list(range(n))
    pages: list[int] = []
    for part in spec.split(","):
        match = re.fullmatch(r"\s*(\d+)(?:-(\d+))?\s*", part)
        if match is None:
            raise ValueError(f"not a page or a range: {part!r}")
        first = int(match[1])
        last = int(match[2] or first)
        if not 1 <= first <= min(last, n):
            raise ValueError(f"no such pages: {part.strip()} (the document has {n})")
        pages += range(first - 1, min(last, n))
    return pages


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("pdf", type=Path)
    ap.add_argument("--pages", help="Page numbers and ranges, e.g. 1-3,5 (default: all pages).")
    ap.add_argument("--dpi", type=int, default=100)
    ap.add_argument("--out", type=Path, help="PNG output directory (default: next to the PDF).")
    args = ap.parse_args(namespace=_Arguments())

    doc = pymupdf.open(args.pdf)
    try:
        pages = parse_pages(args.pages, doc.page_count)
    except ValueError as e:
        ap.error(str(e))
    out = args.out or args.pdf.parent / f"{args.pdf.stem}-pages"
    out.mkdir(parents=True, exist_ok=True)
    print(f"{args.pdf}: {doc.page_count} pages")
    for i in pages:
        png = out / f"page-{i + 1:02d}.png"
        doc[i].get_pixmap(dpi=args.dpi).save(png)
        print(png)


if __name__ == "__main__":
    main()
