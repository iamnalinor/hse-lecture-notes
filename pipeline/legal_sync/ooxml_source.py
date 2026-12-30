"""Reads the text parts of a .docx: accepts tracked changes and refuses what the converter does not know.

The converter and the fidelity check share this reader, so neither would notice an element that both skip.
Hence every element that may print something must be listed here, and an unknown one stops the document.
"""

from __future__ import annotations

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


def read_part(archive: zipfile.ZipFile, name: str) -> ET.Element:
    """The root of `word/<name>.xml` as the document looks once its tracked changes are accepted."""
    root = ET.fromstring(archive.read(f"word/{name}.xml"))
    _accept_changes(root)
    for node in root:
        if node.tag in _CHILDREN:
            _check_children(node, _CHILDREN[node.tag], name)
    fields = [node.get(f"{W}fldCharType") for node in root.iter(f"{W}fldChar")]
    if fields.count("begin") != fields.count("separate"):
        # Word draws such a field itself: a symbol, an equation or a check box.
        raise ValueError("Unsupported field without a stored result in DOCX")
    return root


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
