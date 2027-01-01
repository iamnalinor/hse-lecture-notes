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
from itertools import pairwise

from .docx_to_md import _plain_text
from .ooxml_numbering import W
from .ooxml_source import M, read_part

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
        if tag in ("p", "div", "li", "td", "th", "tr", "br", "h1", "h2", "h3", "h4", "section", "sup", "sub"):
            self.parts.append(" ")
        num = dict(attrs).get("data-source-number")
        if num:
            self.parts.append(f" {num} ")

    def handle_endtag(self, tag: str) -> None:
        if tag == "math":
            self._in_math = False
        elif tag == "annotation":
            self._in_annotation = False
        if tag in ("p", "div", "li", "td", "th", "tr", "h1", "h2", "h3", "h4", "section", "sup", "sub"):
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


def _source_content(data: bytes) -> list[ET.Element]:
    """Paragraphs of the body and tables, then those of the referenced footnotes."""
    paragraphs: list[ET.Element] = []
    with zipfile.ZipFile(io.BytesIO(data)) as z:
        names = set(z.namelist())
        doc = read_part(z, "document")
        body = doc.find(f"{W}body")
        referenced_fn_ids: set[str] = set()
        if body is not None:
            for paragraph in body.iter(f"{W}p"):
                # Read original runs independently of the converter. Symbol marks are punctuation
                # to tokenize(); only an isolated numeric mark would add a spurious word.
                for run in paragraph.iter(f"{W}r"):
                    for ref, node in pairwise(run):
                        if (
                            ref.tag == f"{W}footnoteReference"
                            and ref.get(f"{W}customMarkFollows") in ("1", "true", "on")
                            and node.tag == f"{W}t"
                            and (node.text or "").isdecimal()
                        ):
                            node.text = ""
                paragraphs.append(paragraph)
                for reference in paragraph.iter(f"{W}footnoteReference"):
                    referenced_fn_ids.add(reference.get(f"{W}id", ""))

        if "word/footnotes.xml" in names and referenced_fn_ids:
            fn_root = read_part(z, "footnotes")
            for fn in fn_root.findall(f"{W}footnote"):
                if fn.attrib.get(f"{W}id", "") in referenced_fn_ids:
                    paragraphs.extend(fn.iter(f"{W}p"))
    return paragraphs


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
        paragraphs = _source_content(payload)
        expected += tokenize("\n".join(_plain_text(p, split_scripts=True) for p in paragraphs))
        for expression in (node for p in paragraphs for node in p.iter(f"{M}oMath")):
            formula = "".join(node.text or "" for node in expression.iter(f"{M}t"))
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
    "html_to_text",
    "tokenize",
    "verify_word_fidelity",
]
