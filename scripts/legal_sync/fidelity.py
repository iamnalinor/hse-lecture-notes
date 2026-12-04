"""End-to-end word-fidelity verification: raw .docx XML vs rendered HTML fragment.

Ensures that neither OOXML conversion nor Pandoc/Lua rendering drops a single word,
number, table cell, or footnote from the official HSE .docx source.
"""

from __future__ import annotations

import io
import re
import xml.etree.ElementTree as ET
import zipfile
from collections import Counter
from html.parser import HTMLParser

from .docx_to_md import _is_toc_paragraph, _is_toc_sdt, _iter_body_blocks, _plain_text
from .ooxml_numbering import W

_TOKEN_RE = re.compile(r"[0-9A-Za-zА-Яа-яЁё]+")


def tokenize(text: str) -> Counter[str]:
    """Normalize text to a multiset of lowercase alphanumeric tokens (ё -> е)."""
    normalized = text.lower().replace("ё", "е")
    return Counter(_TOKEN_RE.findall(normalized))


class _HtmlTextExtractor(HTMLParser):
    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.parts: list[str] = []

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        if tag in ("p", "div", "li", "td", "th", "tr", "br", "h1", "h2", "h3", "h4", "section", "sup"):
            self.parts.append(" ")
        num = dict(attrs).get("data-number")
        if num:
            self.parts.append(f" {num} ")

    def handle_endtag(self, tag: str) -> None:
        if tag in ("p", "div", "li", "td", "th", "tr", "h1", "h2", "h3", "h4", "section"):
            self.parts.append(" ")

    def handle_data(self, data: str) -> None:
        self.parts.append(data)


def html_to_text(html_fragment: str) -> str:
    parser = _HtmlTextExtractor()
    parser.feed(html_fragment)
    return "".join(parser.parts)


def extract_docx_source_text(data: bytes) -> str:
    """Extract all non-TOC text from a .docx file: body paragraphs, tables, and referenced footnotes."""
    parts: list[str] = []
    with zipfile.ZipFile(io.BytesIO(data)) as z:
        names = set(z.namelist())
        doc = ET.fromstring(z.read("word/document.xml"))
        body = doc.find(f"{W}body")
        referenced_fn_ids: set[str] = set()
        if body is not None:
            for block in _iter_body_blocks(body):
                if block.tag == f"{W}p":
                    if _is_toc_paragraph(block):
                        continue
                    parts.append(_plain_text(block))
                elif block.tag == f"{W}tbl":
                    parts.extend(_plain_text(p) for p in block.iter(f"{W}p"))
                for ref in block.iter(f"{W}footnoteReference"):
                    fid = ref.attrib.get(f"{W}id", "")
                    if fid:
                        referenced_fn_ids.add(fid)

        if "word/footnotes.xml" in names and referenced_fn_ids:
            fn_root = ET.fromstring(z.read("word/footnotes.xml"))
            for fn in fn_root.findall(f"{W}footnote"):
                if fn.attrib.get(f"{W}id", "") in referenced_fn_ids:
                    parts.extend(_plain_text(p) for p in fn.findall(f".//{W}p"))
    return "\n".join(p for p in parts if p)


def verify_word_fidelity(
    docx_payloads: list[bytes],
    rendered_html: str,
    *,
    extra_preserved_text: str = "",
) -> list[tuple[str, int]]:
    """Return list of (token, missing_count) present in .docx sources but absent in rendered HTML.

    `extra_preserved_text` covers preamble/approval lines stored in front matter (title, approval stamp)
    so every single non-TOC token in the .docx is accounted for.
    """
    expected: Counter[str] = Counter()
    for payload in docx_payloads:
        expected += tokenize(extract_docx_source_text(payload))

    actual = tokenize(html_to_text(rendered_html)) + tokenize(extra_preserved_text)
    missing: list[tuple[str, int]] = []
    for tok, count in expected.items():
        shortfall = count - actual.get(tok, 0)
        if shortfall > 0:
            missing.append((tok, shortfall))
    missing.sort(key=lambda item: (-item[1], item[0]))
    return missing


__all__ = ["_is_toc_sdt", "extract_docx_source_text", "html_to_text", "tokenize", "verify_word_fidelity"]
