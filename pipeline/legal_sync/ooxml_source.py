"""Reads the text parts of a .docx: accepts tracked changes and refuses what the converter does not know.

The converter and the fidelity check share this reader, so neither would notice an element that both skip.
Hence every element that may print something must be listed here, and an unknown one stops the document.
"""

from __future__ import annotations

import dataclasses
import re
import xml.etree.ElementTree as ET
import zipfile

from .ooxml_numbering import W

M = "{http://schemas.openxmlformats.org/officeDocument/2006/math}"


def _w(names: str) -> frozenset[str]:
    return frozenset(f"{W}{name}" for name in names.split())


_REMOVED = _w("del moveFrom")
_KEPT = _w("ins moveTo")
_WRAPPERS = _w("sdt sdtContent customXml")
_BLOCKS = _w("p tbl") | _WRAPPERS
_INLINES = _w("r hyperlink smartTag fldSimple") | _WRAPPERS | {f"{M}oMath", f"{M}oMathPara"}
# What may stand inside each element. A wrapper holds the same as the element around it.
_CHILDREN = {
    **dict.fromkeys(_w("body tc footnote"), _BLOCKS),
    f"{W}tbl": _w("tr") | _WRAPPERS,
    f"{W}tr": _w("tc") | _WRAPPERS,
    **dict.fromkeys(_w("p hyperlink smartTag fldSimple"), _INLINES),
    f"{W}r": _w("t tab br noBreakHyphen footnoteReference drawing pict"),
}
# These print nothing that belongs to the text. The mark of a footnote is printed by the page itself.
_SILENT = _w(
    "bookmarkStart bookmarkEnd commentRangeStart commentRangeEnd commentReference annotationRef proofErr "
    "permStart permEnd moveFromRangeStart moveFromRangeEnd moveToRangeStart moveToRangeEnd "
    "tblGrid tblPrEx fldData fldChar instrText softHyphen lastRenderedPageBreak "
    "footnoteRef separator continuationSeparator"
)
# These print something. The rest of a run is silent.
_OBJECTS = _w("footnoteReference drawing pict")
_PRINTED = _w("tab br noBreakHyphen") | _OBJECTS | {f"{M}oMath"}
_CONTENTS_TITLES = ("оглавление", "содержание")
_SCRIPT = "script"
_HIDDEN = "\0"  # Stands for a hidden run. XML cannot contain it.


def read_part(archive: zipfile.ZipFile, name: str) -> ET.Element:
    """The root of `word/<name>.xml` with the tracked changes accepted and without the table of contents."""
    root = ET.fromstring(archive.read(f"word/{name}.xml"))
    _accept_changes(root)
    _drop_contents(root, _check_fields(root))
    _apply_run_styles(root, _RunStyles(archive))
    for node in root:
        if node.tag in _CHILDREN:
            _check_children(node, _CHILDREN[node.tag], name)
    return root


def is_minor_punctuation(text: str) -> bool:
    """Whether the text is only spaces and punctuation, which read the same raised or lowered."""
    return not text.strip(" \t\n\xa0.,;:")


def _prints(node: ET.Element) -> bool:
    return bool(node.text) if node.tag == f"{W}t" else node.tag in _PRINTED


def _is_field_result(node: ET.Element) -> bool:
    """Whether the node proves that the file stores the result of a field. A space may be left by an export."""
    return _prints(node) and node.tag not in (f"{W}tab", f"{W}br") and (node.text or "x").strip() != ""


@dataclasses.dataclass
class _Field:
    code: str = ""
    in_result: bool = False
    has_result: bool = False

    @property
    def is_contents(self) -> bool:
        return self.code.split()[:1] == ["TOC"]


def _check_fields(root: ET.Element) -> set[ET.Element]:
    """Refuse the fields whose text is not stored in the file. Return what a contents field fills in: runs and paragraphs.

    Word draws a field without a stored result itself: a symbol, an equation or a check box.
    """
    fields: list[_Field] = []
    contents: set[ET.Element] = set()
    own_text: set[ET.Element] = set()
    paragraph = run = root
    for node in root.iter():
        kind = node.get(f"{W}fldCharType") if node.tag == f"{W}fldChar" else None
        if node.tag == f"{W}p":
            paragraph = node
        elif node.tag == f"{W}r":
            run = node
        elif node.tag == f"{W}fldSimple" and not any(map(_is_field_result, node.iter())):
            raise ValueError("Unsupported field without a stored result in DOCX")
        elif kind == "begin":
            fields.append(_Field())
        elif kind and not fields:
            raise ValueError("Unsupported field without a beginning in DOCX")
        elif kind == "separate":
            fields[-1].in_result = True
        elif kind == "end":
            if not fields.pop().has_result:
                raise ValueError("Unsupported field without a stored result in DOCX")
        elif node.tag == f"{W}instrText" and fields:
            fields[-1].code += node.text or ""
        elif _prints(node):
            if not all(field.in_result for field in fields):
                raise ValueError("Unsupported text inside the code of a field in DOCX")
            for field in fields:
                field.has_result |= _is_field_result(node)
            owner = node if node.tag == f"{M}oMath" else run
            (contents if any(field.is_contents for field in fields) else own_text).update((paragraph, owner))
    if fields:
        raise ValueError("Unsupported field without an end in DOCX")
    return contents - own_text


def _drop_contents(parent: ET.Element, contents: set[ET.Element], *, in_gallery: bool = False) -> None:
    """Remove the table of contents that Word fills in. The page prints its own.

    A name proves nothing: a user may call a field or a style «Содержание». Only the block that Word inserts has
    such a title. A user may type below the contents inside the same block, so the rest of it stays.
    """
    for child in list(parent):
        gallery = child.find(f"{W}sdtPr/{W}docPartObj/{W}docPartGallery")
        is_gallery = in_gallery or (
            gallery is not None and gallery.get(f"{W}val", "").lower() == "table of contents"
        )
        is_title = is_gallery and child.tag == f"{W}p" and _text(child).casefold() in _CONTENTS_TITLES
        if child in contents or is_title:
            parent.remove(child)
        else:
            _drop_contents(child, contents, in_gallery=is_gallery)


def _text(node: ET.Element) -> str:
    return "".join(t.text or "" for t in node.iter(f"{W}t")).strip()


def is_on(properties: ET.Element | None, name: str) -> bool:
    """Whether the on/off property is present and not switched off."""
    node = properties.find(f"{W}{name}") if properties is not None else None
    return node is not None and node.get(f"{W}val", "true").lower() not in ("0", "false", "off", "none")


class _RunStyles:
    """Properties that a run takes from its own style and from the style of its paragraph."""

    def __init__(self, archive: zipfile.ZipFile) -> None:
        self._styles: dict[str | None, ET.Element] = {}
        self._default: str | None = None
        if "word/styles.xml" in archive.namelist():
            for style in ET.fromstring(archive.read("word/styles.xml")).iter(f"{W}style"):
                style_id = style.get(f"{W}styleId")
                self._styles[style_id] = style
                if style.get(f"{W}type") == "paragraph" and style.get(f"{W}default") in ("1", "true"):
                    self._default = style_id

    def sources(self, paragraph: ET.Element, run: ET.Element) -> list[ET.Element]:
        """Every `w:rPr` that applies to the run, the strongest one first."""
        own = run.find(f"{W}rPr")
        run_style, paragraph_style = run.find(f"{W}rPr/{W}rStyle"), paragraph.find(f"{W}pPr/{W}pStyle")
        found = [own] if own is not None else []
        for first_id in (
            run_style.get(f"{W}val") if run_style is not None else None,
            paragraph_style.get(f"{W}val") if paragraph_style is not None else self._default,
        ):
            style_id = first_id
            seen: set[str | None] = set()
            while style_id in self._styles and style_id not in seen:
                seen.add(style_id)
                style = self._styles[style_id]
                if (properties := style.find(f"{W}rPr")) is not None:
                    found.append(properties)
                parent = style.find(f"{W}basedOn")
                style_id = parent.get(f"{W}val") if parent is not None else None
        return found


def _apply_run_styles(root: ET.Element, styles: _RunStyles) -> None:
    """Refuse text that Word hides or strikes out, and store the raised or lowered position in each run."""
    for paragraph in root.iter(f"{W}p"):
        visible = ""
        shifts: set[str] = set()
        for run in paragraph.iter(f"{W}r"):
            if not any(map(_prints, run)):
                continue
            text = "".join(node.text or "" for node in run.iter(f"{W}t"))
            sources = styles.sources(paragraph, run)
            if any(
                is_on(next((s for s in sources if s.find(f"{W}{name}") is not None), None), name)
                for name in ("vanish", "strike", "dstrike")
            ):
                # A forgotten mark on a lone full stop or a space changes nothing: popatkus has one.
                if not is_minor_punctuation(text) or any(n.tag in _OBJECTS for n in run):
                    raise ValueError("Unsupported hidden or struck out text in DOCX")
                visible += _HIDDEN
            else:
                visible += text or " "
            aligned = (
                node.get(f"{W}val", "") for s in sources if (node := s.find(f"{W}vertAlign")) is not None
            )
            script = {"superscript": "sup", "subscript": "sub"}.get(next(aligned, ""), "")
            run.set(_SCRIPT, script)
            if not script and not is_minor_punctuation(text):
                shifted = (
                    node.get(f"{W}val", "0") for s in sources if (node := s.find(f"{W}position")) is not None
                )
                shifts.add(next(shifted, "0"))
        # Between digits the same mark changes the number: 2,5 and 25.
        if re.search(rf"\d{_HIDDEN}+\d", visible):
            raise ValueError("Unsupported hidden or struck out text inside a number in DOCX")
        # It may be an exponent or a matter of looks. A paragraph that is shifted as a whole reads the same.
        if len(shifts) > 1:
            raise ValueError("Unsupported text raised or lowered by hand in DOCX")


def run_script(run: ET.Element) -> str:
    """The HTML tag of raised or lowered text, or an empty string."""
    return run.get(_SCRIPT, "")


def _accept_changes(parent: ET.Element) -> None:
    children: list[ET.Element] = []
    for child in parent:
        if child.tag in _REMOVED or child.find(f"{W}trPr/{W}del") is not None:
            continue
        if any(child.find(f"{W}tcPr/{W}{change}") is not None for change in ("cellDel", "cellMerge")):
            raise ValueError("Unsupported tracked change of table cells in DOCX")
        mark_removed = any(child.find(f"{W}pPr/{W}rPr/{tag}") is not None for tag in _REMOVED)
        _accept_changes(child)
        if child.tag in _KEPT:
            children.extend(child)
        elif not mark_removed:
            children.append(child)
        elif any(node.tag in (f"{W}r", f"{M}oMath") for node in child.iter()):
            raise ValueError("Unsupported tracked change that joins two paragraphs in DOCX")
        if child.tag == f"{W}cr":
            child.tag = f"{W}br"
    parent[:] = children


def _check_children(parent: ET.Element, allowed: frozenset[str], part: str) -> None:
    for child in parent:
        if child.tag in allowed:
            if child.tag in _WRAPPERS:
                _check_children(child, allowed, part)
            elif child.tag in _CHILDREN:
                _check_children(child, _CHILDREN[child.tag], part)
            elif child.tag == f"{W}t" and any("\ue000" <= ch <= "\uf8ff" for ch in child.text or ""):
                raise ValueError(f"Unsupported character of a symbol font in {part}.xml")
        elif child.tag not in _SILENT and not (child.tag.startswith(W) and child.tag.endswith("Pr")):
            raise ValueError(f"Unsupported element in {part}.xml: {child.tag.rpartition('}')[2]}")
