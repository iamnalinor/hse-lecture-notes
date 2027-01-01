"""Deterministic OOXML (.docx) to Pandoc Markdown converter for HSE legal documents.

Preserves 100% verbatim text, computed Word auto-numbering (word/numbering.xml),
tables (including merged cells), footnotes, hyperlinks, and embedded form images.
"""

from __future__ import annotations

import dataclasses
import hashlib
import html as html_lib
import io
import itertools
import json
import re
import subprocess
import xml.etree.ElementTree as ET
import zipfile
from collections.abc import Iterable
from typing import Any

import pypandoc

from .ooxml_numbering import ListMarker, NumberingTracker, W
from .ooxml_source import M, is_minor_punctuation, is_on, read_part, run_script
from .table_layout import LIST_PREFIX, TableCell, normalize_research_ordinals, scoring_table

R_NS = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
A_NS = "http://schemas.openxmlformats.org/drawingml/2006/main"
V_NS = "urn:schemas-microsoft-com:vml"
R = f"{{{R_NS}}}"
A = f"{{{A_NS}}}"
V = f"{{{V_NS}}}"

_DOCX_ROOT_RELS = (
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
    '<Relationship Id="rId1" Target="word/document.xml" '
    'Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument"/>'
    "</Relationships>"
)

# Characters with special meaning in Pandoc `markdown+tex_math_dollars+fenced_divs+citations`.
_PANDOC_ESCAPE_RE = re.compile(r"([\\$@*_<>`~^|\[\]])")
_LEADING_MD_RE = re.compile(r"^([#>\-+])(\s)")
_LEADING_OL_RE = re.compile(r"^(\d+)([.)]\s)")

_EXPLICIT_CLAUSE_RE = re.compile(r"^(\d+(?:\.\d+)*)\.(?:\s+|$|(?=[а-яёА-ЯЁa-zA-Z]))(.*)$")
_DOTLESS_CLAUSE_RE = re.compile(r"^(\d+)\s+[А-ЯЁA-Z]")
_DOTLESS_SUBCLAUSE_RE = re.compile(r"^\d+(?:\.\d+){2,}(?=\s+[А-ЯЁа-яё])")
_EXPLICIT_SUBITEM_RE = re.compile(r"^([а-яёa-z0-9]{1,3}\))\s+(.*)$")
_EXPLICIT_DASH_RE = re.compile(r"^[-–—•]\s+(.*)$")
# «– 2 балла» may be a penalty or an item. The mark of an item reads the same as text, but a lost minus does not,
# so only a range («1-4 разряд») is surely an item.
_NUMBER_LINE_RE = re.compile(r"\d[\d\s.,]*(?![\d\s.,]|[-–]\d)")
_RELATIONS = "=≠≈≤≥<>"
# HSE multiplies with the letter «х» too.
_OPERATOR = rf"(?:[×*·∙⋅÷/+±{_RELATIONS}]|(?<![^\W\d_])[хxХX](?![^\W\d_]))"
_FORMULA_START_RE = re.compile(f"[{_RELATIONS}]")
# A formula goes on when a line starts with a sign or the line before it ends with one.
_LEADING_SIGN_RE = re.compile(rf"[-–—−]|{_OPERATOR}")
_TRAILING_SIGN_RE = re.compile(rf"(?:[-–—−]|{_OPERATOR})$")
# Below a formula only prose is an item: it starts with a lower-case word and has no operator before punctuation.
# A single word may be a term.
_FORMULA_LINE_RE = re.compile(
    r"(?![а-яёa-z]{2,}(?![\w.]))"
    r"|\S+(?:\s+\w)?(?:[,;.]?$|,?\s+где\b)"
    rf"|(?:[^,;:]|,(?=\d))*?(?:{_OPERATOR}|\s[-–—−]\s)"
)
# The end of a sentence or of an item, but not of an abbreviation: «С.п.о. = П.с.о.». A list of terms follows «где».
_FORMULA_END_RE = re.compile(r"(?:[;:]|(?<!\.\w)\.|\bгде)$")
_TABLE_LABEL_RE = re.compile(r"^Таблица\s+\d+\.?$", re.IGNORECASE)
_ROMAN_HEADING_RE = re.compile(r"^[IVXLCDM]+\.$")
_NUMERIC_HEADING_RE = re.compile(r"^\d+\.$")
_SECTION_PREFIX_RE = re.compile(r"^(?:Раздел|Глава|Приложение)\s+[IVXLCDM\d]+", re.IGNORECASE)
_GLOSSARY_HEADING_RE = re.compile(
    r"^(?:Используемые\s+(?:понятия|обозначения)|Понятия и сокращения|Термины(?:,\s*(?:определения|сокращения)|\s+и\s+определения)|"
    r"Список используемых понятий|Основные понятия)",
    re.IGNORECASE,
)
# A term starts like a sentence. A lower-case line with a dash continues the previous definition.
_GLOSSARY_TERM_RE = re.compile(r"^(?=[«\"(]?[А-ЯЁA-Z0-9])((?:[^–—(]|\([^)]*\)){2,110}?)\s+[–—-]\s+(.+)$")
_RASTER_SIGNATURES = {"png": b"\x89PNG\r\n\x1a\n", "jpg": b"\xff\xd8\xff", "jpeg": b"\xff\xd8\xff"}
# Requisites may be left out of the page, and the fidelity check excuses them. A date, a number or an appendix
# label alone may be content, so only a whole stamp is recognised. Its lines are joined with a line feed.
_NUMBER = r"№\s*[\w./-]+"
_STAMP_DATE = (
    r"(?:от\s+)?[«\"]?\d{1,2}(?:\.\d{2}\.\d{4}|[»\"]?\s+[а-я]+\s+\d{4})(?:\s*(?:г\.|года))?"
    rf"(?:\s*{_NUMBER})?"
)
_STAMP_ISSUER = (
    r"(?:(?:приказом|решением|протоколом)(?:\s+уч[её]ного\s+совета)?|уч[её]ным\s+советом|ректором)"
    r"(?:\s+НИУ\s+ВШЭ)?"
)
_STAMP_PROTOCOL = rf"\(?протокол\s+(?:{_STAMP_DATE}|{_NUMBER})\)?"
_STAMP_DECISION = rf"{_STAMP_ISSUER}(?:\s+{_STAMP_DATE}(?:,?\s+{_STAMP_PROTOCOL})?|,?\s+{_STAMP_PROTOCOL})"
_COVER_YEAR = r"(?:19|20)\d{2}(?:\s*г\.?)?"
_APPENDIX = r"(?P<label>Приложение(?:\s+(?P<number>\d+))?)"
_APPENDIX_RE = re.compile(_APPENDIX, re.IGNORECASE)
_APPENDIX_STAMP_RE = re.compile(rf"{_APPENDIX}(?:\s+(?P<parent>к\b.*))?", re.IGNORECASE)
_BARE_APPENDIX_HEADING_RE = re.compile(r"(#+ Приложение(?:\s+\d+)?) \{#([\w:-]+)\}", re.IGNORECASE)
_STAMP_ORDER = rf"к\s+приказу(?:\s+НИУ\s+ВШЭ)?\s+{_STAMP_DATE}"
_STAMP_APPROVAL = (
    rf"УТВЕРЖДЕН[ОЫА]?\s+{_STAMP_DECISION}(?:\s+введен[оыа]?\s+в\s+действие\s+{_STAMP_DECISION})?"
    # The source of plagiarism_ai prints the preposition twice.
    rf"(?:\s+(?:с\s+)?с\s+изменениями,\s+(?:внесенными|утвержденными)\s+{_STAMP_DECISION}"
    rf"(?:,\s+(?:введенными\s+в\s+действие\s+)?{_STAMP_DECISION})*)?"
)
_STAMP_RE = re.compile(
    # A reference to an order without the approval may be an item of a list.
    rf"(?:{_APPENDIX}\s+)?(?:{_STAMP_ORDER}\s+)?{_STAMP_APPROVAL}",
    re.IGNORECASE,
)
_COVER_RE = re.compile(rf"Москва,?\s*{_COVER_YEAR}|Оглавление|Содержание", re.IGNORECASE)
# The longest group of lines that is looked through for a stamp or the title: characters, and blocks with blank ones.
_STAMP_LENGTH = 2000
_STAMP_BLOCKS = 100
# How a stamp «к Положению о …» declines the first word of a title. An unknown title stays in the text.
_TITLE_DATIVES = {
    "положение": "положению",
    "порядок": "порядку",
    "правила": "правилам",
    "регламент": "регламенту",
    "альбом": "альбому",
    "перечень": "перечню",
}
_OBJECT_TAGS = {f"{W}drawing", f"{W}pict", f"{M}oMath"}


_TRANSLIT = {
    "а": "a",
    "б": "b",
    "в": "v",
    "г": "g",
    "д": "d",
    "е": "e",
    "ё": "e",
    "ж": "zh",
    "з": "z",
    "и": "i",
    "й": "y",
    "к": "k",
    "л": "l",
    "м": "m",
    "н": "n",
    "о": "o",
    "п": "p",
    "р": "r",
    "с": "s",
    "т": "t",
    "у": "u",
    "ф": "f",
    "х": "h",
    "ц": "ts",
    "ч": "ch",
    "ш": "sh",
    "щ": "sch",
    "ъ": "",
    "ы": "y",
    "ь": "",
    "э": "e",
    "ю": "yu",
    "я": "ya",
}


@dataclasses.dataclass
class ExtractedAsset:
    filename: str  # <sha1>.<ext>
    data: bytes


@dataclasses.dataclass(frozen=True)
class _Token:
    """A piece of a paragraph: plain text with its formatting, or ready markup."""

    text: str
    is_raw: bool = False
    bold: bool = False
    italic: bool = False
    script: str = ""  # `sup` or `sub`

    def has_format_of(self, other: _Token) -> bool:
        return dataclasses.replace(self, text="") == dataclasses.replace(other, text="")


@dataclasses.dataclass
class _OpenClause:
    id: str
    attrs: str
    number: str  # Empty for a term of the glossary.
    lines: list[str]


@dataclasses.dataclass
class ConvertedDocx:
    markdown: str
    approval_lines: list[str]
    assets: list[ExtractedAsset]
    merged_title_suffix: str = ""
    appendix_title_in_body: bool = False


def escape_pandoc_text(text: str) -> str:
    """Escape Pandoc Markdown/TeX/citation metacharacters in plain prose text."""
    return _PANDOC_ESCAPE_RE.sub(r"\\\1", text)


def escape_line_start(text: str) -> str:
    """Prevent plain text lines from being parsed as Markdown headings, lists, or blockquotes."""
    text = _LEADING_MD_RE.sub(r"\\\1\2", text)
    return _LEADING_OL_RE.sub(r"\1\\\2", text)


def _with_marker(marker: ListMarker | None, text: str, *, as_html: bool = False) -> str:
    """The rendered text of a paragraph after the marker that Word prints. A number may be the whole paragraph."""
    if marker is None or (marker.is_bullet and not text):
        return text
    label = html_lib.escape(marker.text) if as_html else escape_pandoc_text(marker.text)
    return f"{label} {text}".strip()


def slugify_ru(text: str, max_len: int = 44) -> str:
    """Transliterate Russian/ASCII text into a stable lowercase underscore identifier."""
    out: list[str] = []
    for ch in text.lower():
        if ch in _TRANSLIT:
            out.append(_TRANSLIT[ch])
        elif ch.isascii() and ch.isalnum():
            out.append(ch)
        else:
            out.append("_")
    slug = re.sub(r"_+", "_", "".join(out)).strip("_")
    return (slug[:max_len].rstrip("_")) or "item"


def _clean_ws(text: str) -> str:
    return re.sub(r"[ \t]+", " ", text.replace("\xa0", " ")).strip()


def _load_rels(z: zipfile.ZipFile, rels_path: str) -> dict[str, tuple[str, str]]:
    """Return rId -> (target, target_mode)."""
    if rels_path not in z.namelist():
        return {}
    root = ET.fromstring(z.read(rels_path))
    rels: dict[str, tuple[str, str]] = {}
    for rel in root:
        if rel.tag.endswith("Relationship"):
            rid = rel.attrib.get("Id", "")
            target = rel.attrib.get("Target", "")
            mode = rel.attrib.get("TargetMode", "")
            if rid:
                rels[rid] = (target, mode)
    return rels


def _load_heading_styles(styles_xml: bytes | None) -> dict[str, int]:
    """Map styleId -> outline level (0-based) for heading styles."""
    if not styles_xml:
        return {}
    root = ET.fromstring(styles_xml)
    out: dict[str, int] = {}
    for st in root.findall(f"{W}style"):
        sid = st.attrib.get(f"{W}styleId", "")
        if not sid:
            continue
        name_el = st.find(f"{W}name")
        name = (name_el.attrib.get(f"{W}val", "") if name_el is not None else "").lower()
        ol = st.find(f"{W}pPr/{W}outlineLvl")
        if ol is not None:
            v = ol.attrib.get(f"{W}val", "")
            if v.isdigit() and int(v) <= 3:
                out[sid] = int(v)
                continue
        m = re.match(r"^(?:heading|заголовок)\s*(\d)$", name)
        if m:
            out[sid] = int(m.group(1)) - 1
    return out


def _iter_children(parent: ET.Element, *tags: str) -> list[ET.Element]:
    """Children of the body, a table, a row or a cell, also those inside content controls."""
    blocks: list[ET.Element] = []
    for child in parent:
        if child.tag in tags:
            blocks.append(child)
        elif child.tag == f"{W}sdt":
            content = child.find(f"{W}sdtContent")
            if content is not None:
                blocks.extend(_iter_children(content, *tags))
        elif child.tag == f"{W}customXml":
            blocks.extend(_iter_children(child, *tags))
    return blocks


def _remove_custom_marks(root: ET.Element) -> None:
    """Only edit the converter's copy. Word can put the following sentence in the same text node."""
    for run in root.iter(f"{W}r"):
        for index, ref in enumerate(run):
            if ref.tag != f"{W}footnoteReference" or ref.get(f"{W}customMarkFollows") not in (
                "1",
                "true",
                "on",
            ):
                continue
            following = run[index + 1] if index + 1 < len(run) else None
            if following is not None and following.tag == f"{W}t":
                text = following.text or ""
                if mark := re.match(r"\*+|[†‡]", text):
                    following.text = text[mark.end() :]
                    continue
                if re.fullmatch(r"[0-9]+", text):
                    following.text = ""
                    continue
            raise ValueError("Ambiguous custom footnote mark in DOCX")


def _plain_text(el: ET.Element, *, split_scripts: bool = False, with_math: bool = False) -> str:
    """The text without formatting. `split_scripts` keeps 10² apart from 102, `with_math` adds Office Math."""
    parts: list[str] = []
    script = last_script = ""
    for node in el.iter():
        if node.tag == f"{W}r":
            script = run_script(node)
        if node.tag == f"{W}footnoteReference":
            parts.append(" ")
        if node.tag == f"{W}t":
            if node.text:
                if split_scripts and script != last_script:
                    parts.append(" ")
                last_script = script
                parts.append(node.text)
        elif node.tag in (f"{W}tab", f"{W}br"):
            parts.append(" ")
        elif node.tag == f"{W}noBreakHyphen":
            parts.append("-")
        elif with_math and node.tag == f"{M}t":
            parts.append(node.text or "")
    return _clean_ws("".join(parts))


def _words(text: str) -> list[str]:
    return re.findall(r"[^\W_]+", text.casefold().replace("ё", "е"))


def _names_document(text: str, titles: Iterable[list[str]], *, partly: bool = False) -> bool:
    """Whether the text is «к Положению о …» with one of the full titles, given as words, or its start if `partly`.

    Only the first word of the title is declined. Anything beyond the title makes the line content.
    """
    words = _words(text)
    names = (
        ["к", _TITLE_DATIVES[title[0]], *title[1:]]
        for title in titles
        if len(title) > 1 and title[0] in _TITLE_DATIVES
    )
    return any(words == (name[: len(words)] if partly else name) for name in names)


def _continues_numbering(last: str, number: str) -> bool:
    """Whether `number` comes right after `last`: its first child, or the next one at any level above."""
    if not last:
        return False
    old, new = ([int(part) for part in value.split(".")] for value in (last, number))
    depth = len(new) - 1
    return new == [*old, 1] or (depth < len(old) and new == [*old[:depth], old[depth] + 1])


def _has_content(footnote: ET.Element) -> bool:
    return bool(_plain_text(footnote)) or any(node.tag in _OBJECT_TAGS for node in footnote.iter())


def _is_all_bold(p: ET.Element) -> bool:
    flags: list[bool] = []
    for r in p.findall(f".//{W}r"):
        txt = "".join(t.text or "" for t in r.findall(f"{W}t")).strip()
        if txt:
            flags.append(is_on(r.find(f"{W}rPr"), "b"))
    return bool(flags) and all(flags)


def _has_scripts(p: ET.Element) -> bool:
    """Whether some of the text is raised or lowered. A paragraph that is raised as a whole is just small print."""
    scripts = {run_script(r) for r in p.iter(f"{W}r") if not is_minor_punctuation(_plain_text(r))}
    return len(scripts) > 1


def _settle_scripts(tokens: list[_Token]) -> Iterable[_Token]:
    """Limit raised and lowered text to its core: spaces around it and lone punctuation stay on the line.

    Word splits an index into runs at will, so its runs are judged together.
    """
    for (script, is_raw), run in itertools.groupby(tokens, key=lambda token: (token.script, token.is_raw)):
        group = list(run)
        text = "".join(token.text for token in group)
        if is_raw or not script:
            yield from group
            continue
        start, end = len(text) - len(text.lstrip()), len(text.rstrip())
        if is_minor_punctuation(text):
            start = end = len(text)
        offset = 0
        for token in group:
            cuts = [min(max(edge - offset, 0), len(token.text)) for edge in (start, end)]
            offset += len(token.text)
            lead, core, trail = token.text[: cuts[0]], token.text[cuts[0] : cuts[1]], token.text[cuts[1] :]
            for part, tag in ((lead, ""), (core, script), (trail, "")):
                if part:
                    yield dataclasses.replace(token, text=part, script=tag)


def _alignment(p: ET.Element) -> str:
    jc = p.find(f"{W}pPr/{W}jc")
    return jc.attrib.get(f"{W}val", "") if jc is not None else ""


def _pstyle(p: ET.Element) -> str:
    st = p.find(f"{W}pPr/{W}pStyle")
    return st.attrib.get(f"{W}val", "") if st is not None else ""


def _convert_office_math(expressions: list[ET.Element]) -> dict[ET.Element, str]:
    if not expressions:
        return {}
    # Give Pandoc's OMML reader only the expressions, one per paragraph. This
    # keeps the association with the source elements independent of DOCX layout.
    ET.register_namespace("m", M[1:-1])
    ET.register_namespace("w", W[1:-1])
    document = ET.Element(f"{W}document")
    body = ET.SubElement(document, f"{W}body")
    for expression in expressions:
        ET.SubElement(body, f"{W}p").append(expression)
    package = io.BytesIO()
    with zipfile.ZipFile(package, "w") as archive:
        archive.writestr("_rels/.rels", _DOCX_ROOT_RELS)
        archive.writestr("word/document.xml", ET.tostring(document))
    data = json.loads(
        subprocess.check_output(
            [pypandoc.get_pandoc_path(), "-f", "docx", "-t", "json"], input=package.getvalue()
        )
    )
    blocks = data["blocks"]
    if len(blocks) != len(expressions) or any(
        block["t"] != "Para" or len(block["c"]) != 1 or block["c"][0]["t"] != "Math" for block in blocks
    ):
        raise ValueError("Pandoc could not convert every Office Math expression")
    return {
        expression: block["c"][0]["c"][1].strip()
        for expression, block in zip(expressions, blocks, strict=True)
    }


class _DocxConverter:
    """Single-pass stateful converter for one DOCX payload."""

    def __init__(
        self,
        data: bytes,
        *,
        appendix_number: int | None = None,
        heading_base_level: int = 2,
        skip_title: str = "",
        document_title: str = "",
        parent_titles: tuple[str, ...] = (),
    ) -> None:
        self._appendix_number = appendix_number
        self._id_prefix = "" if appendix_number is None else f"app_{appendix_number}_"
        self._clause_prefix = self._id_prefix
        self._fn_prefix = "fn" if appendix_number is None else f"app{appendix_number}_fn"
        self._heading_base_level = heading_base_level
        title = re.sub(r"^Приложение\s+\d+(?:[.:]?\s+|$)", "", skip_title, flags=re.IGNORECASE)
        # The page prints «Приложение N» of an appendix file itself, so one such label may go.
        self._own_label_allowed = appendix_number is not None
        self._skip_title = re.sub(r"\s+", " ", title).strip().casefold()
        self._title_words = _words(document_title or title)
        self._parent_title_words = [_words(parent) for parent in parent_titles]
        self._merged_title_suffix = ""
        self._appendix_title_in_body = False
        self._has_roman_headings = False
        self._used_ids: set[str] = set()
        self._assets: dict[str, ExtractedAsset] = {}
        self._rendered_objects: set[ET.Element] = set()
        self._used_footnotes: list[str] = []
        self._table_footnotes: list[str] = []
        self._footnotes_raw: dict[str, ET.Element] = {}
        # Paragraphs where a dash at the start is a minus, not the mark of a list item.
        self._minuses: set[ET.Element] = set()
        self._footnote_markers: dict[ET.Element, ListMarker | None] = {}
        self._rels: dict[str, tuple[str, str]] = {}
        self._fn_rels: dict[str, tuple[str, str]] = {}
        self._heading_styles: dict[str, int] = {}
        self._in_glossary = False
        self._in_template = False
        self._current_heading = ""
        self._open_clause: _OpenClause | None = None
        self._last_clause_number = ""  # Survives the end of the clause, up to the next heading.
        # Index of the first line of the open clause that may belong to its parent clause instead.
        self._parent_text_start: int | None = None
        # The same text in `_out` after a captioned table closed the clause. The clause is right before it.
        self._detached_text: slice | None = None
        self._out: list[str] = []
        self._approval_lines: list[str] = []
        self._started_body = False
        # One stamp may stand before the title. A later one may be content.
        self._stamp_allowed = True
        self._sec_counter = 0
        self._in_syllabus = False

        with zipfile.ZipFile(io.BytesIO(data)) as z:
            self._zip = z
            names = set(z.namelist())
            styles_xml = z.read("word/styles.xml") if "word/styles.xml" in names else None
            numbering_xml = z.read("word/numbering.xml") if "word/numbering.xml" in names else None
            self._heading_styles = _load_heading_styles(styles_xml)
            self._numbering = NumberingTracker(numbering_xml, styles_xml)
            self._rels = _load_rels(z, "word/_rels/document.xml.rels")
            self._fn_rels = _load_rels(z, "word/_rels/footnotes.xml.rels")
            doc_root = read_part(z, "document")
            fn_root = read_part(z, "footnotes") if "word/footnotes.xml" in names else None
            expressions = list(doc_root.iter(f"{M}oMath"))
            self._find_minuses(doc_root)
            if fn_root is not None:
                self._find_minuses(fn_root)
                expressions.extend(fn_root.iter(f"{M}oMath"))
                self._load_footnotes(fn_root)
            self._check_references(doc_root, NumberingTracker(numbering_xml, styles_xml))
            self._office_math = _convert_office_math(expressions)
            body = doc_root.find(f"{W}body")
            if body is not None:
                self._process_body(body)
            # Footnotes may hold images, so they are rendered while the archive is open.
            self._out.extend(
                f"[^{self._fn_prefix}_{fid}]: {self._render_footnote(fid)}" for fid in self._used_footnotes
            )

    def _load_footnotes(self, fn_root: ET.Element) -> None:
        for fn in fn_root.findall(f"{W}footnote"):
            ftype = fn.attrib.get(f"{W}type", "")
            fid = fn.attrib.get(f"{W}id", "")
            if ftype not in ("separator", "continuationSeparator") and fid and _has_content(fn):
                self._footnotes_raw[fid] = fn

    def _check_references(self, doc_root: ET.Element, numbering: NumberingTracker) -> None:
        _remove_custom_marks(doc_root)
        # Word counts the lists of footnotes apart from the body, in the order of the references.
        references = doc_root.iter(f"{W}footnoteReference")
        for fid in dict.fromkeys(ref.get(f"{W}id", "") for ref in references):
            if fid not in self._footnotes_raw:
                raise ValueError(f"Missing definition for footnote {fid} in DOCX")
            if self._footnotes_raw[fid].find(f".//{W}tbl") is not None:
                raise ValueError(f"Unsupported table in footnote {fid} in DOCX")
            for p in self._footnote_paragraphs(fid):
                self._footnote_markers[p] = self._next_marker(p, numbering)

    def _find_minuses(self, root: ET.Element) -> None:
        """A dash may be a minus before a number and on a line that continues a formula."""
        for container in root.iter():
            if container.tag not in (f"{W}body", f"{W}tc", f"{W}footnote"):
                continue
            in_formula = open_sign = False
            for block in _iter_children(container, f"{W}p", f"{W}tbl"):
                if block.tag == f"{W}tbl":
                    in_formula = open_sign = False
                    continue
                if not (text := _plain_text(block, with_math=True)):
                    continue
                line = re.sub(r"^[-–—−]\s*", "", text)
                if _NUMBER_LINE_RE.match(line) or (in_formula and _FORMULA_LINE_RE.match(line)):
                    self._minuses.add(block)
                continues = in_formula and (
                    open_sign or bool(_LEADING_SIGN_RE.match(text)) or self._numbering.is_numbered(block)
                )
                starts = _FORMULA_START_RE.search(text) is not None
                in_formula = (starts or continues) and not _FORMULA_END_RE.search(text)
                open_sign = _TRAILING_SIGN_RE.search(text) is not None

    def _next_marker(self, p: ET.Element, numbering: NumberingTracker) -> ListMarker | None:
        marker = numbering.next_marker(p)
        if marker is not None and marker.is_dash and p in self._minuses:
            return dataclasses.replace(marker, text="–", is_bullet=False)
        return marker

    def _count_omitted(self, blocks: list[ET.Element]) -> None:
        """Advance the lists over blocks that the page leaves out: a level without a visible number still counts."""
        for block in blocks:
            for p in block.iter(f"{W}p"):
                self._next_marker(p, self._numbering)

    def _footnote_paragraphs(self, fid: str) -> list[ET.Element]:
        return list(self._footnotes_raw[fid].iter(f"{W}p"))

    def result(self) -> ConvertedDocx:
        md = "\n\n".join(part for part in self._out if part.strip()).strip()
        return ConvertedDocx(
            markdown=md,
            approval_lines=self._approval_lines,
            assets=list(self._assets.values()),
            merged_title_suffix=self._merged_title_suffix,
            appendix_title_in_body=self._appendix_title_in_body,
        )

    def _unique_id(self, base: str, *, prefix: str | None = None) -> str:
        full = f"{self._id_prefix if prefix is None else prefix}{base}"
        if full not in self._used_ids:
            self._used_ids.add(full)
            return full
        n = 2
        while f"{full}_{n}" in self._used_ids:
            n += 1
        candidate = f"{full}_{n}"
        self._used_ids.add(candidate)
        return candidate

    def _extract_image(self, rid: str, rels: dict[str, tuple[str, str]]) -> str | None:
        target, mode = rels.get(rid, ("", ""))
        if not target or mode == "External":
            return None
        member = target if target.startswith("word/") else f"word/{target.lstrip('./')}"
        if member not in self._zip.namelist():
            return None
        raw = self._zip.read(member)
        ext = member.rsplit(".", 1)[-1].lower() if "." in member else "png"
        signature = _RASTER_SIGNATURES.get(ext)
        if signature is None or not raw.startswith(signature):
            raise ValueError(f"Unsupported raster image in DOCX: {member}")
        sha = hashlib.sha1(raw).hexdigest()[:12]
        filename = f"{sha}.{ext}"
        self._assets[filename] = ExtractedAsset(filename=filename, data=raw)
        return filename

    def _render_drawing(
        self, child: ET.Element, *, rels: dict[str, tuple[str, str]], as_html: bool
    ) -> str | None:
        images = [*child.iter(f"{A}blip"), *child.iter(f"{V}imagedata")]
        if len(images) != 1:
            return None
        image = images[0]
        rid = image.get(f"{R}embed" if image.tag == f"{A}blip" else f"{R}id")
        fname = self._extract_image(rid, rels) if rid else None
        if not fname:
            return None
        self._rendered_objects.add(child)
        docpr = child.find(".//{http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing}docPr")
        alt_raw = (docpr.attrib.get("descr") or docpr.attrib.get("title") or "") if docpr is not None else ""
        alt_clean = re.sub(r"\s+", " ", alt_raw).strip()
        lower = alt_clean.casefold()
        if "автоматически созданное описание" in lower or "automatically generated" in lower:
            alt_clean = ""
        alt = alt_clean or self._current_heading or "Иллюстрация из документа"
        if as_html:
            return f'<img src="fig/{fname}" alt="{html_lib.escape(alt, quote=True)}" />'
        return f"![{escape_pandoc_text(alt)}](fig/{fname})"

    def _collect_run_tokens(
        self,
        r: ET.Element,
        *,
        rels: dict[str, tuple[str, str]],
        as_html: bool,
        allow_footnotes: bool,
        out: list[_Token],
    ) -> None:
        rpr = r.find(f"{W}rPr")
        style = _Token("", bold=is_on(rpr, "b"), italic=is_on(rpr, "i"), script=run_script(r))

        for child in r:
            if child.tag == f"{W}t":
                if child.text:
                    out.append(dataclasses.replace(style, text=child.text))
            elif child.tag == f"{W}tab":
                out.append(dataclasses.replace(style, text=" "))
            elif child.tag == f"{W}br":
                out.append(dataclasses.replace(style, text="\n"))
            elif child.tag == f"{W}noBreakHyphen":
                out.append(dataclasses.replace(style, text="-"))
            elif child.tag == f"{W}footnoteReference" and allow_footnotes:
                fid = child.attrib[f"{W}id"]
                if as_html:
                    if fid not in self._table_footnotes:
                        self._table_footnotes.append(fid)
                    out.append(_Token(f"<sup>[{html_lib.escape(fid)}]</sup>", is_raw=True))
                else:
                    if fid not in self._used_footnotes:
                        self._used_footnotes.append(fid)
                    out.append(_Token(f"[^{self._fn_prefix}_{fid}]", is_raw=True))
            elif child.tag in (f"{W}drawing", f"{W}pict"):
                img = self._render_drawing(child, rels=rels, as_html=as_html)
                if img:
                    out.append(_Token(img, is_raw=True))

    def _collect_inline_tokens(
        self,
        parent: ET.Element,
        *,
        rels: dict[str, tuple[str, str]],
        as_html: bool,
        allow_footnotes: bool,
        out: list[_Token],
    ) -> None:
        for child in parent:
            if child.tag == f"{W}r":
                self._collect_run_tokens(
                    child, rels=rels, as_html=as_html, allow_footnotes=allow_footnotes, out=out
                )
            elif child.tag == f"{M}oMath":
                out.append(_Token(self._render_math(child, display=False, as_html=as_html), is_raw=True))
            elif child.tag == f"{M}oMathPara":
                out.extend(
                    _Token(self._render_math(expression, display=True, as_html=as_html), is_raw=True)
                    for expression in child.findall(f"{M}oMath")
                )
            elif child.tag == f"{W}hyperlink":
                rid = child.attrib.get(f"{R}id", "")
                target, mode = rels.get(rid, ("", ""))
                inner_tokens: list[_Token] = []
                self._collect_inline_tokens(
                    child, rels=rels, as_html=as_html, allow_footnotes=allow_footnotes, out=inner_tokens
                )
                inner = self._format_tokens(inner_tokens, as_html=as_html)
                if (
                    mode == "External"
                    and target.startswith(("http://", "https://", "mailto:"))
                    and inner.strip()
                ):
                    if as_html:
                        link = f'<a href="{html_lib.escape(target)}">{inner}</a>'
                    else:
                        lead, trail = inner.split(inner.strip(), 1)
                        link = f"{lead}[{inner.strip()}]({target}){trail}"
                    out.append(_Token(link, is_raw=True))
                else:
                    out.extend(inner_tokens)
            elif child.tag == f"{W}sdt":
                content = child.find(f"{W}sdtContent")
                if content is not None:
                    self._collect_inline_tokens(
                        content, rels=rels, as_html=as_html, allow_footnotes=allow_footnotes, out=out
                    )
            elif child.tag in (f"{W}smartTag", f"{W}fldSimple", f"{W}customXml"):
                self._collect_inline_tokens(
                    child, rels=rels, as_html=as_html, allow_footnotes=allow_footnotes, out=out
                )

    def _render_math(self, expression: ET.Element, *, display: bool, as_html: bool) -> str:
        self._rendered_objects.add(expression)
        tex = re.sub(r"\{\\bullet\s+([^{}]+)\}_", r"\\bullet \1_", self._office_math[expression])
        # Word also stores literal prose before some variable definitions as OMML.
        if re.fullmatch(r"[а-яёА-ЯЁ]+\\?", tex):
            text = tex.rstrip("\\")
            return text + (("<br />" if as_html else "\\\n") if display else "")
        delimiter = "$$" if display else "$"
        markdown = f"{delimiter}{tex}{delimiter}"
        if as_html:
            return (
                pypandoc.convert_text(markdown, "html5", format="markdown", extra_args=["--mathml"])
                .strip()
                .removeprefix("<p>")
                .removesuffix("</p>")
            )
        return markdown

    def _format_tokens(self, tokens: list[_Token], *, as_html: bool) -> str:
        # Merge adjacent text runs with the same formatting so Word run splits never break words.
        merged: list[_Token] = []
        for token in _settle_scripts(tokens):
            if merged and not token.is_raw and merged[-1].has_format_of(token):
                merged[-1] = dataclasses.replace(token, text=merged[-1].text + token.text)
            else:
                merged.append(token)
        parts: list[str] = []
        script = ""
        for idx, token in enumerate(merged):
            text = token.text
            if token.script != script:
                parts.append(
                    (f"</{script}>" if script else "") + (f"<{token.script}>" if token.script else "")
                )
                script = token.script
            if token.is_raw:
                parts.append(text)
                continue
            before = merged[idx - 1] if idx > 0 else None
            after = merged[idx + 1] if idx + 1 < len(merged) else None
            prev_ch = before.text[-1:] if before is not None and not before.is_raw else ""
            next_ch = after.text[:1] if after is not None and not after.is_raw else ""
            intraword = (token.bold or token.italic) and (
                (prev_ch.isalnum() and text[:1].isalnum()) or (next_ch.isalnum() and text[-1:].isalnum())
            )
            parts.append(
                self._format_text(text, token.bold, token.italic, as_html=as_html, intraword=intraword)
            )
        return "".join(parts) + (f"</{script}>" if script else "")

    def _format_text(self, text: str, bold: bool, italic: bool, *, as_html: bool, intraword: bool) -> str:
        raw = text.replace("\xa0", " ")
        if as_html:
            escaped = html_lib.escape(raw).replace("\n", "<br />")
            if not raw.strip():
                return escaped
            if bold and italic:
                return f"<strong><em>{escaped}</em></strong>"
            if bold:
                return f"<strong>{escaped}</strong>"
            return f"<em>{escaped}</em>" if italic else escaped

        # Emphasis that starts or ends with a space or a line break would print literal asterisks.
        core = raw.strip(" \t\n")
        if not core:
            return raw.replace("\n", "  \n")
        lead, trail = (part.replace("\n", "  \n") for part in raw.split(core, 1))
        escaped = escape_pandoc_text(core).replace("\n", "  \n")
        if intraword:
            # Asterisks inside a word are not emphasis. Pandoc still reads Markdown between the tags.
            wrapped = f"<em>{escaped}</em>" if italic else escaped
            wrapped = f"<strong>{wrapped}</strong>" if bold else wrapped
        elif bold and italic:
            wrapped = f"***{escaped}***"
        elif bold:
            wrapped = f"**{escaped}**"
        elif italic:
            wrapped = f"*{escaped}*"
        else:
            wrapped = escaped
        return f"{lead}{wrapped}{trail}"

    def _render_inlines(
        self,
        p: ET.Element,
        *,
        rels: dict[str, tuple[str, str]] | None = None,
        as_html: bool = False,
        allow_footnotes: bool = True,
    ) -> str:
        active_rels = self._rels if rels is None else rels
        tokens: list[_Token] = []
        self._collect_inline_tokens(
            p, rels=active_rels, as_html=as_html, allow_footnotes=allow_footnotes, out=tokens
        )
        if not _has_scripts(p):
            tokens = [dataclasses.replace(token, script="") for token in tokens]
        rendered = self._format_tokens(tokens, as_html=as_html)
        return re.sub(r"[ \t]{2,}(?![ \t\n])", " ", rendered).strip()

    def _check_objects(self, block: ET.Element, where: str) -> None:
        if block.tag in _OBJECT_TAGS:
            if block not in self._rendered_objects:
                raise ValueError(f"{where} has an object that cannot be converted: {block.tag}")
            return
        for child in block:
            self._check_objects(child, where)

    def _render_footnote(self, fid: str) -> str:
        paras = [
            _with_marker(
                self._footnote_markers.get(p),
                self._render_inlines(p, rels=self._fn_rels, as_html=False, allow_footnotes=False),
            )
            for p in self._footnote_paragraphs(fid)
        ]
        # Hard line breaks keep the items of a list apart and the footnote in one paragraph.
        text = escape_line_start("  \n".join(filter(None, paras)))
        self._check_objects(self._footnotes_raw[fid], f"Footnote {fid}")
        if not text:
            raise ValueError(f"Footnote {fid} has content that cannot be converted")
        return text

    def _render_heading_text(self, p: ET.Element) -> str:
        """Heading text that keeps formulas and images; plain text alone would lose them."""
        tokens: list[_Token] = []
        self._collect_inline_tokens(p, rels=self._rels, as_html=False, allow_footnotes=False, out=tokens)
        plain_tokens = [dataclasses.replace(token, bold=False, italic=False) for token in tokens]
        return re.sub(r"\s+", " ", self._format_tokens(plain_tokens, as_html=False)).strip()

    def _flush_clause(self) -> None:
        if self._open_clause is None:
            return
        lines = self._open_clause.lines
        body = "\n\n".join(line for line in lines[: self._parent_text_start] if line.strip()).strip()
        if body:
            self._out.append(
                f"::: {{.clause #{self._open_clause.id} {self._open_clause.attrs}}}\n{body}\n:::"
            )
        if self._parent_text_start is not None:
            start = len(self._out)
            self._out.extend(lines[self._parent_text_start :])
            self._detached_text = slice(start, len(self._out))
        self._parent_text_start = None
        self._open_clause = None

    def _open_new_clause(self, cid: str, attrs: str, first_para: str, *, number: str = "") -> None:
        last = self._last_clause_number
        if number and last and number.count(".") >= last.count(".") and _continues_numbering(last, number):
            # The enumeration was not over, so the text before this number belongs to the last item.
            self._parent_text_start = None
            if (text := self._detached_text) is not None:
                clause = self._out[text.start - 1].removesuffix("\n:::")
                self._out[text.start - 1 : text.stop] = ["\n\n".join([clause, *self._out[text]]) + "\n:::"]
        self._flush_clause()
        self._detached_text = None
        self._last_clause_number = number
        self._open_clause = _OpenClause(cid, attrs, number, [first_para] if first_para else [])

    def _append_to_clause_or_body(self, text: str) -> None:
        if not text:
            return
        if self._open_clause is not None:
            self._open_clause.lines.append(text)
        else:
            self._out.append(text)

    def _is_section_heading(self, p: ET.Element, plain: str, marker: ListMarker | None) -> bool:
        if not plain or len(plain) > 240 or (plain.startswith("(") and plain.endswith(")")):
            return False
        if self._in_template:
            is_roman = (
                marker is not None and not marker.is_bullet and bool(_ROMAN_HEADING_RE.match(marker.text))
            )
            return bool((_SECTION_PREFIX_RE.match(plain) and not plain.endswith((";", ","))) or is_roman)
        style = _pstyle(p)
        jc = _alignment(p)
        bold = _is_all_bold(p)
        if (
            (style in self._heading_styles and not plain.endswith(";"))
            or _GLOSSARY_HEADING_RE.match(plain)
            or (_SECTION_PREFIX_RE.match(plain) and not plain.endswith((";", ",")))
        ):
            return True
        if marker is not None and not marker.is_bullet:
            is_roman = bool(_ROMAN_HEADING_RE.match(marker.text)) and not plain.endswith(";")
            is_num_head = (
                bool(_NUMERIC_HEADING_RE.match(marker.text))
                and (jc == "center" or bold)
                and not plain.endswith((";", "."))
            )
            if is_roman or is_num_head:
                return True
        return (
            (jc == "center" or (bold and _EXPLICIT_CLAUSE_RE.match(plain) is None))
            and not plain.endswith((";", ".", ","))
            and len(plain) <= 180
        )

    def _is_unknown_preamble(self, p: ET.Element, plain: str, marker: ListMarker | None) -> bool:
        return (
            not self._started_body
            and marker is None
            and _pstyle(p) not in self._heading_styles
            and p.find(f".//{W}footnoteReference") is None
            and len(plain) < 350
            and not plain.endswith(".")
            and not _GLOSSARY_HEADING_RE.match(plain)
            and not _SECTION_PREFIX_RE.match(plain)
            and not re.match(r"^(?:\d+(?:\.\d+)*\.|[IVXLCDM]+\.)", plain)
        )

    def _repeats_title(self, lines: list[str], *, centered: bool) -> bool:
        """The page prints the title as its own heading. A centered title may leave out its end."""
        words = _words(" ".join(lines))
        return bool(words) and (
            words == self._title_words or (centered and words == self._title_words[: len(words)])
        )

    def _emit_heading(
        self,
        title_plain: str,
        title_rendered: str,
        marker: ListMarker | None,
        *,
        level: int = 2,
        title_markdown: str | None = None,
    ) -> None:
        self._flush_clause()
        self._detached_text = None
        self._last_clause_number = ""
        self._started_body = True
        full = (
            f"{marker.text} {title_plain}".strip()
            if marker and not title_plain.startswith(marker.text)
            else title_plain
        )
        fn_refs = "".join(re.findall(r"\[\^[^\]]+\]", title_rendered))
        normalized = re.sub(r"\s+", " ", full).strip().casefold()
        if self._skip_title and not _APPENDIX_RE.fullmatch(full):
            matches = normalized == self._skip_title
            self._skip_title = ""
            if matches:
                if not self._out and title_markdown is None:
                    self._sec_counter += 1
                    sid = self._unique_id(f"sec_{self._sec_counter}")
                    self._merged_title_suffix += f"{fn_refs}[]{{#{sid}}}"
                    self._current_heading = full
                    return
                self._appendix_title_in_body = True
        if marker and _ROMAN_HEADING_RE.match(marker.text):
            self._has_roman_headings = True
        if self._has_roman_headings and marker and _NUMERIC_HEADING_RE.match(marker.text):
            level = max(level, self._heading_base_level + 1)
        level = max(self._heading_base_level, min(level, 4))
        if re.match(r"^\d+(?:\.\d+)+\.\s", full):
            level = max(level, self._heading_base_level + 1)
        if title_plain == "Syllabus":
            self._in_syllabus = True
            level = 3
        elif _SECTION_PREFIX_RE.match(full):
            self._in_syllabus = False
            self._in_template = False
        elif self._in_syllabus:
            level = 5 if re.match(r"^[a-z]\)\s", full) else 4
        if re.match(r"^Образец\b", full, re.IGNORECASE):
            self._in_template = True
        if not self._id_prefix and (app_m := re.match(r"^Приложение\s+(\d+)\b", full, re.IGNORECASE)):
            self._clause_prefix = f"app_{app_m.group(1)}_"
        self._in_glossary = bool(_GLOSSARY_HEADING_RE.match(re.sub(r"^\d+\.\s*", "", title_plain)))
        self._current_heading = full
        self._sec_counter += 1
        if self._in_glossary:
            sid = self._unique_id("sec_glossary")
            # Links to the ordinary number of this section keep working.
            fn_refs += f"[]{{#{self._unique_id(f'sec_{self._sec_counter}')}}}"
        else:
            sid = self._unique_id(f"sec_{self._sec_counter}")
        hashes = "#" * level
        text = escape_pandoc_text(full)
        if title_markdown is not None:
            prefix = full.removesuffix(title_plain)
            text = f"{escape_pandoc_text(prefix)}{title_markdown}"
        label = _BARE_APPENDIX_HEADING_RE.fullmatch(self._out[-1]) if self._out else None
        if (
            label
            and label[1].count("#") == level
            and marker is None
            and not self._in_glossary
            and not _SECTION_PREFIX_RE.match(full)
            and not re.match(r"(?:\d+|[IVXLCDM]+)\.", full)
        ):
            # «Приложение N» and its title are one heading. Links to both keep working.
            self._out[-1] = f"{label[1]}. {text}{fn_refs}[]{{#{sid}}} {{#{label[2]}}}"
            return
        self._out.append(f"{hashes} {text}{fn_refs} {{#{sid}}}")

    def _emit_body_paragraph(
        self, plain: str, rendered: str, marker: ListMarker | None, dotless_clause: str | None
    ) -> None:
        if self._in_glossary and marker is None and (gm := _GLOSSARY_TERM_RE.match(plain)):
            term = gm.group(1).split(" (далее", 1)[0].strip()
            tid = self._unique_id(f"term_{slugify_ru(term)}")
            self._open_new_clause(
                tid, f'term="{term.replace(chr(34), chr(39))}"', escape_line_start(rendered)
            )
            return

        clause_num = dotless_clause
        if marker is not None:
            if marker.is_bullet:
                self._append_to_clause_or_body(f"- {rendered}")
                return
            num_clean = marker.text.rstrip(".")
            if re.fullmatch(r"\d+(?:\.\d+)*", num_clean):
                clause_num = num_clean
            else:
                self._append_to_clause_or_body(
                    f"- []{{.legal-list-label}} {escape_pandoc_text(marker.text)} {rendered}"
                )
                return
        elif (em := _EXPLICIT_CLAUSE_RE.match(plain)) and em.group(2).strip():
            clause_num = em.group(1)
        elif _EXPLICIT_SUBITEM_RE.match(plain):
            self._append_to_clause_or_body(f"- []{{.legal-list-label}} {escape_line_start(rendered)}")
            return
        elif _EXPLICIT_DASH_RE.match(plain) and _EXPLICIT_DASH_RE.match(rendered):
            self._append_to_clause_or_body(f"- {re.sub(r'^[-–—•]\s+', '', rendered, count=1)}")
            return

        if clause_num is not None:
            cid = self._unique_id("p_" + clause_num.replace(".", "_"), prefix=self._clause_prefix)
            punctuation = "" if dotless_clause else r"\."
            space = r"\s*" if marker is None and not dotless_clause else r"\s+"
            prefix = rf"^(\*{{1,3}})?{re.escape(clause_num)}{punctuation}(\*{{1,3}})?{space}"
            body_md, count = re.subn(
                prefix, lambda m: (m[1] or "") if m[2] is None else "", rendered, count=1
            )
            attrs = f'number="{clause_num}"'
            if count:
                # The checker must credit only markers that were part of the source paragraph.
                attrs += f' source-number="{clause_num}"'
            self._open_new_clause(cid, attrs, escape_line_start(body_md), number=clause_num)
        else:
            if self._open_clause is not None and self._returns_to_parent_clause(plain):
                self._parent_text_start = len(self._open_clause.lines)
            self._append_to_clause_or_body(escape_line_start(rendered))

    def _returns_to_parent_clause(self, plain: str) -> bool:
        """Whether an unnumbered paragraph follows a finished enumeration («4.1.4 …; 4.1.5 … .»).

        An item of an enumeration starts with a lower-case letter and the last one ends with a full stop.
        A new sentence after it belongs to the clause above, not to the last item. The next number may still
        show that the item was not the last one, see `_open_new_clause`.
        """
        if self._open_clause is None or not self._open_clause.lines or self._parent_text_start is not None:
            return False
        lines = self._open_clause.lines
        return (
            self._open_clause.number.count(".") >= 2
            and lines[0].lstrip("*")[:1].islower()
            and lines[-1].rstrip("*").endswith(".")
            and plain[:1].isupper()
        )

    def _dotless_subclause(self, plain: str) -> str | None:
        """Number of a clause printed as «4.4.1 текст», if it comes right after the last clause.

        Without that context a line can start with a version or a date.
        """
        match = _DOTLESS_SUBCLAUSE_RE.match(plain)
        if match is None or not _continues_numbering(self._last_clause_number, match[0]):
            return None
        return match[0]

    def _handle_paragraph(
        self, p: ET.Element, previous: ET.Element | None, following: ET.Element | None
    ) -> None:
        plain = _plain_text(p)
        rendered = self._render_inlines(p)
        has_objects = any(node.tag in _OBJECT_TAGS for node in p.iter())
        # Word counts a blank paragraph of a list too and prints its number.
        marker = self._next_marker(p, self._numbering)
        if not rendered.strip():
            rendered = _with_marker(marker, "")
            plain = marker.text if marker and rendered else ""
            # The next paragraph may repeat the number as text.
            repeated = following is not None and re.match(
                rf"{re.escape(plain)}(?!\d)", _plain_text(following)
            )
            if not plain or repeated:
                return
            marker = None
        dotless_clause = None
        if marker is None and following is not None and (match := _DOTLESS_CLAUSE_RE.match(plain)):
            number = match.group(1)
            # A printed child number disambiguates a missing full stop from prose that starts with a number.
            if _plain_text(following).startswith(f"{number}.1. "):
                dotless_clause = number
        if marker is None and dotless_clause is None:
            dotless_clause = self._dotless_subclause(plain)
        if (
            marker is None
            and self._open_clause is not None
            and self._open_clause.lines
            and re.fullmatch(r"[а-яё]+:", plain)
            and previous is not None
            and _pstyle(p) == _pstyle(previous)
            and _plain_text(previous).endswith(",")
        ):
            # A source paragraph break before the final verb is a wrap within the same sentence.
            self._open_clause.lines[-1] += f" {rendered}"
            return
        if not plain:
            self._started_body = True
            if marker is not None:
                rendered = escape_line_start(_with_marker(marker, rendered))
            self._append_to_clause_or_body(rendered)
            return
        if dotless_clause is None and self._is_unknown_preamble(p, plain, marker):
            # Not a requisite, so the reader must see it. The numbering of sections starts with the body.
            self._append_to_clause_or_body(escape_line_start(rendered))
            return
        if dotless_clause is None and self._is_section_heading(p, plain, marker):
            lvl = (
                self._heading_base_level + 1
                if (self._heading_styles.get(_pstyle(p), 0) >= 1)
                else self._heading_base_level
            )
            self._emit_heading(
                plain,
                rendered,
                marker,
                level=lvl,
                title_markdown=self._render_heading_text(p) if has_objects or _has_scripts(p) else None,
            )
            return
        self._started_body = True
        if marker is None and p in self._minuses and _EXPLICIT_DASH_RE.match(plain):
            self._append_to_clause_or_body(escape_line_start(rendered))
            return
        self._emit_body_paragraph(plain, rendered, marker, dotless_clause)

    def _render_table(self, tbl: ET.Element) -> str:
        rows_el = _iter_children(tbl, f"{W}tr")
        if not rows_el:
            return ""
        grid: list[list[dict[str, Any]]] = []
        has_merge = False
        has_multiline = False
        has_fn = False
        for tr in rows_el:
            row_cells: list[dict[str, Any]] = []
            for tc in _iter_children(tr, f"{W}tc"):
                tcpr = tc.find(f"{W}tcPr")
                span_el = tcpr.find(f"{W}gridSpan") if tcpr is not None else None
                colspan = int(span_el.attrib.get(f"{W}val", "1")) if span_el is not None else 1
                vmerge_el = tcpr.find(f"{W}vMerge") if tcpr is not None else None
                vmerge: str | None = None
                if vmerge_el is not None:
                    vmerge = vmerge_el.attrib.get(f"{W}val", "continue")
                if colspan > 1 or vmerge is not None:
                    has_merge = True
                ps = _iter_children(tc, f"{W}p", f"{W}tbl")
                if any(block.tag == f"{W}tbl" for block in ps):
                    raise ValueError("Unsupported table inside a table cell in DOCX")
                if len(ps) > 1 or tc.find(f".//{W}br") is not None:
                    has_multiline = True
                if tc.find(f".//{W}footnoteReference") is not None:
                    has_fn = True
                row_cells.append(
                    {"paragraphs": ps, "colspan": colspan, "vmerge": vmerge, "rowspan": 1, "skip": False}
                )
            grid.append(row_cells)

        # Resolve vertical merges into HTML rowspans (column-index aware via gridSpan).
        if has_merge:
            col_owners: dict[int, dict[str, Any]] = {}
            for row in grid:
                col_idx = 0
                for cell in row:
                    span = cell["colspan"]
                    if cell["vmerge"] == "continue" and col_idx in col_owners:
                        col_owners[col_idx]["rowspan"] += 1
                        cell["skip"] = True
                    else:
                        for c in range(col_idx, col_idx + span):
                            col_owners[c] = cell
                    col_idx += span

        # Use clean Markdown pipe table when structure is rectangular and simple; HTML otherwise.
        col_counts = {len(r) for r in grid}
        if not has_merge and not has_multiline and len(col_counts) == 1 and next(iter(col_counts)) >= 1:
            return self._render_pipe_table(grid)
        return self._render_html_table(grid, allow_fn_notes=has_fn)

    def _render_pipe_table(self, grid: list[list[dict[str, Any]]]) -> str:
        md_rows: list[list[str]] = []
        for row in grid:
            cells: list[str] = []
            for cell in row:
                parts = [
                    _with_marker(self._next_marker(p, self._numbering), self._render_inlines(p))
                    for p in cell["paragraphs"]
                ]
                cells.append(" ".join(filter(None, parts)))
            md_rows.append(cells)
        if not md_rows:
            return ""
        header = md_rows[0]
        sep = ["---"] * len(header)
        lines = [
            "| " + " | ".join(header) + " |",
            "| " + " | ".join(sep) + " |",
            *("| " + " | ".join(r) + " |" for r in md_rows[1:]),
        ]
        return "\n".join(lines)

    def _render_html_table(self, grid: list[list[dict[str, Any]]], *, allow_fn_notes: bool) -> str:
        before_fn = len(self._table_footnotes)
        rows: list[list[TableCell]] = []
        for row in grid:
            cells: list[TableCell] = []
            for cell in row:
                if cell["skip"]:
                    continue
                cell_parts: list[str] = []
                for p in cell["paragraphs"]:
                    rendered = self._render_inlines(p, as_html=True, allow_footnotes=allow_fn_notes)
                    txt = _with_marker(self._next_marker(p, self._numbering), rendered, as_html=True)
                    if p in self._minuses and txt[:1] in "-–—" and LIST_PREFIX.match(txt):
                        # Written as an entity, the minus is not taken for the mark of a list item.
                        txt = f"&#{ord(txt[0])};{txt[1:]}"
                    if txt:
                        cell_parts.append(txt)
                cells.append(TableCell(cell_parts, cell["colspan"], cell["rowspan"]))
            rows.append(cells)
        normalize_research_ordinals(rows)
        lines = [scoring_table(rows) or self._render_standard_table(rows)]
        new_fns = self._table_footnotes[before_fn:]
        for fid in new_fns:
            lines.append("")
            lines.append(f"\\[{fid}\\] {self._render_footnote(fid)}")
        return "\n".join(lines)

    @staticmethod
    def _render_standard_table(rows: list[list[TableCell]]) -> str:
        has_header = len(rows) > 1 and all(cell.rowspan == 1 for cell in rows[0])
        lines = ["<table>"]
        if has_header:
            lines.extend(
                ("<thead>", "<tr>" + "".join(cell.html("th") for cell in rows[0]) + "</tr>", "</thead>")
            )
        lines.append("<tbody>")
        for index, cells in enumerate(rows[int(has_header) :], int(has_header)):
            tag = "th" if index == 0 else "td"
            lines.append("<tr>" + "".join(cell.html(tag) for cell in cells) + "</tr>")
        return "\n".join([*lines, "</tbody>", "</table>"])

    @staticmethod
    def _stamp_table_paragraphs(tbl: ET.Element) -> list[ET.Element]:
        """Paragraphs of the table with blank ones, or nothing if there are too many of them for a stamp."""
        paragraphs = list(itertools.islice(tbl.iter(f"{W}p"), _STAMP_BLOCKS + 1))
        return paragraphs if len(paragraphs) <= _STAMP_BLOCKS else []

    def _is_approval_table(self, tbl: ET.Element) -> bool:
        paragraphs = self._stamp_table_paragraphs(tbl) if self._in_front() else []
        if not all(map(self._is_text_line, paragraphs)):
            return False
        lines = [text for p in paragraphs if (text := _plain_text(p))]
        if len("\n".join(lines)) > _STAMP_LENGTH:
            return False
        if self._is_own_stamp(" ".join(lines)):
            self._own_label_allowed = False
            return True
        if not self._is_approval_stamp("\n".join(lines)):
            return False
        self._stamp_allowed = False
        return True

    def _in_front(self) -> bool:
        """Whether no text of the document has been kept yet. After it any line may be content."""
        return not self._started_body and not self._out and self._open_clause is None

    def _is_approval_stamp(self, text: str) -> bool:
        """Whether the text is the approval of this file. It may start with the number of an appendix to the order."""
        match = _STAMP_RE.fullmatch(text) if self._stamp_allowed else None
        return match is not None and (self._appendix_number is None or self._has_own_number(match))

    def _has_own_number(self, match: re.Match[str]) -> bool:
        return match["number"] is None or int(match["number"]) == self._appendix_number

    def _is_own_stamp(self, text: str) -> bool:
        """Whether the stamp is the label of this appendix file, not of another appendix inside it."""
        match = _APPENDIX_STAMP_RE.fullmatch(text)
        return (
            self._own_label_allowed
            and match is not None
            and self._has_own_number(match)
            # A label with the title of this file belongs to an appendix inside it.
            and _names_document(match["parent"] or "", self._parent_title_words)
        )

    def _appendix_stamp(self, blocks: list[ET.Element], start: int) -> tuple[re.Match[str], int] | None:
        """The stamp «Приложение N к Положению о …» at `start`: its text and the index after it.

        The stamp is a whole table or paragraphs. Its text may be split into lines in any way.
        """
        in_table = blocks[start].tag == f"{W}tbl"
        if in_table:
            paragraphs = self._stamp_table_paragraphs(blocks[start])
            # The whole table goes with the stamp, so a paragraph without text must be really blank.
            if not all(map(self._is_text_line, paragraphs)):
                return None
            candidates = [p for p in paragraphs if _plain_text(p)]
        else:
            candidates = blocks[start : start + _STAMP_BLOCKS]
        text = ""
        for offset, p in enumerate(candidates):
            if p.tag != f"{W}p" or not self._is_text_line(p):
                break
            # A heading below the label is a part of the stamp only while it spells the title.
            is_heading = bool(text) and _pstyle(p) in self._heading_styles
            text = f"{text} {_plain_text(p)}".strip()
            match = _APPENDIX_STAMP_RE.fullmatch(text)
            if match is None or len(text) > _STAMP_LENGTH:
                break
            parent, titles = match["parent"] or "", (self._title_words, *self._parent_title_words)
            if _names_document(parent, titles):
                if not in_table:
                    return match, start + offset + 1
                if offset == len(candidates) - 1:
                    return match, start + 1
            if is_heading and not _names_document(parent, titles, partly=True):
                break
        return None

    def _is_text_line(self, p: ET.Element) -> bool:
        """Whether the plain text of `p` is all that Word prints for it, so nothing else is lost with it."""
        return not self._numbering.is_numbered(p) and not any(
            node.tag in _OBJECT_TAGS or node.tag == f"{W}footnoteReference" for node in p.iter()
        )

    def _front_end(self, blocks: list[ET.Element], start: int) -> int:
        """Index after the longest stamp, title or cover line that begins at `start`, or `start` without one."""
        end = start
        if not self._in_front():
            return end
        lines: list[str] = []
        centered = True
        headings = omitted_headings = 0
        found = ""
        for i in range(start, min(start + _STAMP_BLOCKS, len(blocks))):
            block = blocks[i]
            if block.tag != f"{W}p" or not self._is_text_line(block):
                break
            if not (plain := _plain_text(block)):
                if not lines:
                    break
                continue
            # A stamp may have lines styled as headings. A title or a cover line with that style is a real heading.
            headings += _pstyle(block) in self._heading_styles
            lines.append(plain)
            centered = centered and _alignment(block) == "center"
            text = "\n".join(lines)
            if len(text) > _STAMP_LENGTH:
                break
            if self._is_own_stamp(" ".join(lines)):
                end, found, omitted_headings = i + 1, "label", headings
            elif self._is_approval_stamp(text):
                end, found, omitted_headings = i + 1, "stamp", headings
            elif headings:
                continue
            elif self._repeats_title(lines, centered=centered):
                end, found = i + 1, "title"
            elif _COVER_RE.fullmatch(text):
                end, found = i + 1, "cover"
        if found == "label":
            self._own_label_allowed = False
        if found in ("stamp", "title", "cover"):
            self._stamp_allowed = False
        if found == "title" and self._merged_title_suffix:
            omitted_headings = 1
        for _ in range(omitted_headings):
            # Published links to these headings lead to the heading that the page prints instead of them.
            self._sec_counter += 1
            self._merged_title_suffix += f"[]{{#{self._unique_id(f'sec_{self._sec_counter}')}}}"
        return end

    def _table_caption_end(self, blocks: list[ET.Element], start: int) -> int:
        first = blocks[start]
        if not _TABLE_LABEL_RE.fullmatch(_plain_text(first)) or self._numbering.is_numbered(first):
            return start
        for i in range(start + 1, len(blocks)):
            block = blocks[i]
            if block.tag == f"{W}tbl":
                return i
            if block.tag != f"{W}p":
                break
            plain = _plain_text(block)
            if plain and (_alignment(block) != "center" or _EXPLICIT_CLAUSE_RE.match(plain)):
                break
            if self._numbering.is_numbered(block):
                break
            if not plain and any(node.tag in (f"{W}drawing", f"{W}pict") for node in block.iter()):
                break
        return start

    def _emit_captioned_table(self, paragraphs: list[ET.Element], table: ET.Element) -> None:
        self._flush_clause()
        self._started_body = True
        lines: list[tuple[str, str]] = []
        for p in paragraphs:
            plain = _plain_text(p)
            rendered = " ".join(line.strip() for line in self._render_inlines(p).splitlines())
            if not rendered:
                continue
            sid = ""
            if self._is_section_heading(p, plain, None):
                # Preserve published fragment links and the numbering of later headings.
                self._sec_counter += 1
                sid = self._unique_id(f"sec_{self._sec_counter}")
            lines.append((rendered, sid))
        # The last caption heading used to own the table's search block.
        anchor = next((sid for _, sid in reversed(lines) if sid), "")
        label = _plain_text(paragraphs[0])
        anchor = anchor or self._unique_id(f"table_{label.split()[1].rstrip('.')}")
        rendered_lines = [f"[{text}]{{#{sid}}}" if sid and sid != anchor else text for text, sid in lines]
        caption = "\n\n".join(filter(None, (rendered_lines[0], " ".join(rendered_lines[1:]))))
        self._out.append(
            f'::: {{.legal-table #{anchor} table-label="{label}"}}\n{caption}\n\n{self._render_table(table)}\n:::'
        )

    def _process_body(self, body: ET.Element) -> None:
        blocks = _iter_children(body, f"{W}p", f"{W}tbl")
        i = 0
        while i < len(blocks):
            block = blocks[i]
            i += 1
            if (front_end := self._front_end(blocks, i - 1)) >= i:
                self._count_omitted(blocks[i - 1 : front_end])
                self._approval_lines += filter(None, map(_plain_text, blocks[i - 1 : front_end]))
                i = front_end
                continue
            if block.tag == f"{W}tbl" and self._is_approval_table(block):
                self._count_omitted([block])
                self._approval_lines += filter(None, map(_plain_text, self._stamp_table_paragraphs(block)))
                continue
            if (stamp := self._appendix_stamp(blocks, i - 1)) is not None:
                # The page keeps the label as a heading. Only the title of the whole document goes.
                text, end = stamp
                self._count_omitted(blocks[i - 1 : end])
                i = end
                self._emit_heading(text["label"], "", None, level=self._heading_base_level)
                self._approval_lines.append(text["parent"])
                continue
            if block.tag == f"{W}p":
                caption_end = self._table_caption_end(blocks, i - 1)
                if caption_end >= i:
                    self._count_omitted(blocks[i - 1 : caption_end])
                    self._emit_captioned_table(blocks[i - 1 : caption_end], blocks[caption_end])
                    i = caption_end + 1
                    continue
                previous = blocks[i - 2] if i >= 2 and blocks[i - 2].tag == f"{W}p" else None
                following = blocks[i] if i < len(blocks) and blocks[i].tag == f"{W}p" else None
                self._handle_paragraph(block, previous, following)
            elif block.tag == f"{W}tbl":
                self._started_body = True
                tbl_md = self._render_table(block)
                if tbl_md:
                    self._append_to_clause_or_body(tbl_md)
        self._flush_clause()
        for block in blocks:
            self._check_objects(block, "Document")


def convert_docx_bytes(
    data: bytes,
    *,
    appendix_number: int | None = None,
    heading_base_level: int = 2,
    skip_title: str = "",
    document_title: str = "",
    parent_titles: tuple[str, ...] = (),
) -> ConvertedDocx:
    """Convert raw .docx bytes deterministically into Pandoc Markdown + extracted assets.

    `approval_lines` of the result lists what was left out before the body: requisites and lines that repeat
    `document_title` (or `skip_title` of an appendix). An appendix stamp may also name one of
    `parent_titles`, the forms of the title of the document it belongs to. Everything else stays in the Markdown.
    `appendix_number` marks the file of an appendix. It sets the prefix of the IDs and the label that may go.
    """
    return _DocxConverter(
        data,
        appendix_number=appendix_number,
        heading_base_level=heading_base_level,
        skip_title=skip_title,
        document_title=document_title,
        parent_titles=parent_titles,
    ).result()
