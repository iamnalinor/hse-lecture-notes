"""Synthetic DOCX files with only the parts a test needs."""

from __future__ import annotations

import io
import zipfile

NAMESPACES = " ".join(
    f'xmlns:{prefix}="http://schemas.openxmlformats.org/{path}"'
    for prefix, path in (
        ("w", "wordprocessingml/2006/main"),
        ("r", "officeDocument/2006/relationships"),
        ("m", "officeDocument/2006/math"),
        ("a", "drawingml/2006/main"),
    )
)
_RELATIONSHIPS = "http://schemas.openxmlformats.org/package/2006/relationships"


def make_docx(
    body_xml: str,
    *,
    numbering_xml: str | None = None,
    styles_xml: str | None = None,
    footnotes_xml: str | None = None,
    rels_xml: str | None = None,
    footnote_rels_xml: str | None = None,
    media: dict[str, bytes] | None = None,
) -> bytes:
    parts: dict[str, str | bytes] = {
        "word/document.xml": f"<w:document {NAMESPACES}><w:body>{body_xml}</w:body></w:document>"
    }
    for name, content in (("numbering", numbering_xml), ("styles", styles_xml), ("footnotes", footnotes_xml)):
        if content:
            parts[f"word/{name}.xml"] = f"<w:{name} {NAMESPACES}>{content}</w:{name}>"
    for name, content in (("document", rels_xml), ("footnotes", footnote_rels_xml)):
        if content:
            parts[f"word/_rels/{name}.xml.rels"] = (
                f'<Relationships xmlns="{_RELATIONSHIPS}">{content}</Relationships>'
            )
    for name, data in (media or {}).items():
        parts[f"word/media/{name}"] = data
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as z:
        for name, content in parts.items():
            # The default timestamp of an entry never changes, so the same input gives the same bytes.
            z.writestr(zipfile.ZipInfo(name), content)
    return buf.getvalue()


def paragraph(text: str, *, properties: str = "", extra: str = "") -> str:
    return f"<w:p><w:pPr>{properties}</w:pPr><w:r><w:t>{text}</w:t></w:r>{extra}</w:p>"
