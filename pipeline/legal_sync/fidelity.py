"""End-to-end word-fidelity verification: raw .docx XML vs rendered HTML fragment.

Ensures that neither OOXML conversion nor Pandoc/Lua rendering drops a single word,
number, table cell, footnote, or formula from the official HSE .docx source.
It looks for losses only: added or reordered text passes.
"""

from __future__ import annotations

import io
import re
import unicodedata
import xml.etree.ElementTree as ET
import zipfile
from collections import Counter
from html.parser import HTMLParser

from .docx_to_md import M, _is_toc_paragraph, _is_toc_sdt, _plain_text, visible_nodes
from .ooxml_numbering import W

_TOKEN_RE = re.compile(r"[^\W_]+")


def tokenize(text: str) -> Counter[str]:
    """Normalize text to a multiset of lowercase alphanumeric tokens (ё -> е)."""
    normalized = text.lower().replace("ё", "е")
    return Counter(_TOKEN_RE.findall(normalized))


class _HtmlTextExtractor(HTMLParser):
    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.parts: list[str] = []
        self.formulas: list[str] = []
        self._in_math = False
        self._in_annotation = False

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        if tag == "math":
            self._in_math = True
            self.formulas.append("")
        elif tag == "annotation":
            self._in_annotation = True
        if tag in ("p", "div", "li", "td", "th", "tr", "br", "h1", "h2", "h3", "h4", "section", "sup"):
            self.parts.append(" ")
        num = dict(attrs).get("data-source-number")
        if num:
            self.parts.append(f" {num} ")

    def handle_endtag(self, tag: str) -> None:
        if tag == "math":
            self._in_math = False
        elif tag == "annotation":
            self._in_annotation = False
        if tag in ("p", "div", "li", "td", "th", "tr", "h1", "h2", "h3", "h4", "section"):
            self.parts.append(" ")

    def handle_data(self, data: str) -> None:
        self.parts.append(data)
        # The annotation repeats the formula as TeX.
        if self._in_math and not self._in_annotation:
            self.formulas[-1] += data


def html_to_text(html_fragment: str) -> str:
    parser = _HtmlTextExtractor()
    parser.feed(html_fragment)
    return "".join(parser.parts)


def _formula_key(text: str) -> str:
    """Keep operator signs as well as operands. OMML and MathML may nest them in different orders."""
    normalized = unicodedata.normalize("NFKC", text).casefold()
    normalized = normalized.translate(str.maketrans("−–∙⋅•×∕", "--····/"))
    normalized = normalized.replace(">=", "≥").replace("<=", "≤").replace("!=", "≠")
    return "".join(sorted(ch for ch in normalized if ch.isalnum() or ch in "=≠<>≤≥±+−-*/·÷≈"))


def _source_paragraphs(node: ET.Element):
    if node.tag in (f"{W}del", f"{W}moveFrom") or (node.tag == f"{W}sdt" and _is_toc_sdt(node)):
        return
    if node.tag == f"{W}p":
        if not _is_toc_paragraph(node):
            yield node
        return
    for child in node:
        yield from _source_paragraphs(child)


def _source_content(data: bytes) -> list[ET.Element]:
    """Non-TOC paragraphs of the body and tables, then those of the referenced footnotes."""
    paragraphs: list[ET.Element] = []
    with zipfile.ZipFile(io.BytesIO(data)) as z:
        names = set(z.namelist())
        doc = ET.fromstring(z.read("word/document.xml"))
        body = doc.find(f"{W}body")
        referenced_fn_ids: set[str] = set()
        if body is not None:
            for paragraph in _source_paragraphs(body):
                paragraphs.append(paragraph)
                for node in visible_nodes(paragraph):
                    if node.tag == f"{W}footnoteReference" and (fid := node.get(f"{W}id")):
                        referenced_fn_ids.add(fid)

        if "word/footnotes.xml" in names and referenced_fn_ids:
            fn_root = ET.fromstring(z.read("word/footnotes.xml"))
            for fn in fn_root.findall(f"{W}footnote"):
                if fn.attrib.get(f"{W}id", "") in referenced_fn_ids:
                    paragraphs.extend(node for node in visible_nodes(fn) if node.tag == f"{W}p")
    return paragraphs


def extract_docx_source_text(data: bytes) -> str:
    """Extract all non-TOC text from a .docx file: body paragraphs, tables, and referenced footnotes."""
    return "\n".join(text for p in _source_content(data) if (text := _plain_text(p)))


def extract_docx_formulas(data: bytes) -> list[str]:
    """Symbols of every Office Math expression, read from the XML without the converter."""
    return [
        "".join(node.text or "" for node in expression.iter(f"{M}t"))
        for paragraph in _source_content(data)
        for expression in visible_nodes(paragraph)
        if expression.tag == f"{M}oMath"
    ]


def verify_word_fidelity(
    docx_payloads: list[bytes],
    rendered_html: str,
    *,
    omitted_texts: list[str] | tuple[str, ...] = (),
) -> list[tuple[str, int]]:
    """Return (token, missing count) for source words and formulas missing from the rendered fragment."""
    expected: Counter[str] = Counter()
    formulas: Counter[str] = Counter()
    for payload in docx_payloads:
        expected += tokenize(extract_docx_source_text(payload))
        for formula in extract_docx_formulas(payload):
            # Word also stores plain prose as math, and the converter prints it as text.
            if re.fullmatch(r"\s*[а-яёА-ЯЁ]+\s*", formula):
                expected += tokenize(formula)
            elif key := _formula_key(formula):
                formulas[key] += 1
    for text in omitted_texts:
        expected.subtract(tokenize(text))

    parser = _HtmlTextExtractor()
    parser.feed(rendered_html)
    actual = tokenize("".join(parser.parts))
    lost_formulas = formulas - Counter(_formula_key(text) for text in parser.formulas)
    missing = [(f"formula {key}", count) for key, count in lost_formulas.items()]
    for tok, count in expected.items():
        if count <= 0:
            continue
        shortfall = count - actual.get(tok, 0)
        if shortfall > 0:
            missing.append((tok, shortfall))
    missing.sort(key=lambda item: (-item[1], item[0]))
    return missing


__all__ = [
    "_is_toc_sdt",
    "extract_docx_formulas",
    "extract_docx_source_text",
    "html_to_text",
    "tokenize",
    "verify_word_fidelity",
]
