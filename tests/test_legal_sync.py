"""Focused tests for HSE legal docs sync, OOXML numbering, Pandoc escaping, and word fidelity."""

from __future__ import annotations

import io
import json
import re
import zipfile
from pathlib import Path

import pytest
import yaml

from legal_sync.docx_to_md import convert_docx_bytes, escape_pandoc_text
from legal_sync.fidelity import verify_word_fidelity
from legal_sync.hse_page import encode_url, parse_hse_page
from sync_legal import _render_pandoc_html

ROOT = Path(__file__).resolve().parent.parent
W_DECL = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"'


def _make_docx(
    body_xml: str,
    *,
    numbering_xml: str | None = None,
    styles_xml: str | None = None,
    footnotes_xml: str | None = None,
    rels_xml: str | None = None,
) -> bytes:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as z:
        z.writestr("word/document.xml", f"<w:document {W_DECL}><w:body>{body_xml}</w:body></w:document>")
        if numbering_xml:
            z.writestr("word/numbering.xml", f"<w:numbering {W_DECL}>{numbering_xml}</w:numbering>")
        if styles_xml:
            z.writestr("word/styles.xml", f"<w:styles {W_DECL}>{styles_xml}</w:styles>")
        if footnotes_xml:
            z.writestr("word/footnotes.xml", f"<w:footnotes {W_DECL}>{footnotes_xml}</w:footnotes>")
        if rels_xml:
            z.writestr(
                "word/_rels/document.xml.rels",
                f'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">{rels_xml}</Relationships>',
            )
    return buf.getvalue()


def test_ooxml_multilevel_numbering_and_style_inheritance() -> None:
    numbering = """
    <w:abstractNum w:abstractNumId="1">
      <w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="upperRoman"/><w:lvlText w:val="%1."/></w:lvl>
      <w:lvl w:ilvl="1"><w:start w:val="1"/><w:numFmt w:val="decimal"/><w:lvlText w:val="%2."/></w:lvl>
      <w:lvl w:ilvl="2"><w:start w:val="1"/><w:numFmt w:val="russianLower"/><w:lvlText w:val="%3)"/></w:lvl>
    </w:abstractNum>
    <w:num w:numId="10"><w:abstractNumId w:val="1"/></w:num>
    <w:num w:numId="11"><w:abstractNumId w:val="1"/></w:num>
    """
    styles = """
    <w:style w:type="paragraph" w:styleId="ClauseStyle">
      <w:pPr><w:numPr><w:ilvl w:val="1"/><w:numId w:val="10"/></w:numPr></w:pPr>
    </w:style>
    """
    body = """
    <w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="10"/></w:numPr></w:pPr><w:r><w:t>Общие положения</w:t></w:r></w:p>
    <w:p><w:pPr><w:pStyle w:val="ClauseStyle"/></w:pPr><w:r><w:t>Первый пункт с ценой $100 и @user.</w:t></w:r></w:p>
    <w:p><w:pPr><w:numPr><w:ilvl w:val="2"/><w:numId w:val="10"/></w:numPr></w:pPr><w:r><w:t>подпункт альфа</w:t></w:r></w:p>
    <w:p><w:pPr><w:pStyle w:val="ClauseStyle"/></w:pPr><w:r><w:t>Второй пункт.</w:t></w:r></w:p>
    <w:p><w:pPr><w:numPr><w:ilvl w:val="1"/><w:numId w:val="11"/></w:numPr></w:pPr><w:r><w:t>Новый список.</w:t></w:r></w:p>
    """
    raw = _make_docx(body, numbering_xml=numbering, styles_xml=styles)
    first = convert_docx_bytes(raw)
    second = convert_docx_bytes(raw)
    assert first.markdown == second.markdown  # deterministic

    assert "## I. Общие положения {#sec_1}" in first.markdown
    assert '::: {.clause #p_1 number="1"}' in first.markdown
    assert "- а) подпункт альфа" in first.markdown
    assert '::: {.clause #p_2 number="2"}' in first.markdown
    assert '::: {.clause #p_1_2 number="1"}\nНовый список.' in first.markdown

    rendered = _render_pandoc_html(first.markdown)
    assert verify_word_fidelity([raw], rendered) == []
    assert "$100" in rendered and "@user" in rendered


def test_footnotes_in_table_custom_mark_and_dead_links() -> None:
    footnotes = """
    <w:footnote w:id="1"><w:p><w:r><w:t>Пояснение к таблице.</w:t></w:r></w:p></w:footnote>
    <w:footnote w:id="2"><w:p><w:r><w:t>Сноска с кастомной меткой.</w:t></w:r></w:p></w:footnote>
    """
    rels = """
    <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="about:blank" TargetMode="External"/>
    <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="https://www.hse.ru/" TargetMode="External"/>
    """
    body = """
    <w:p>
      <w:r><w:t>1.1. Текст до трех лет</w:t></w:r>
      <w:r><w:footnoteReference w:customMarkFollows="1" w:id="2"/><w:t>2</w:t></w:r>
      <w:r><w:t> и </w:t></w:r>
      <w:hyperlink r:id="rId1"><w:r><w:t>мертвая ссылка</w:t></w:r></w:hyperlink>
      <w:r><w:t> и </w:t></w:r>
      <w:hyperlink r:id="rId2"><w:r><w:t>сайт ВШЭ</w:t></w:r></w:hyperlink>
    </w:p>
    <w:tbl>
      <w:tr>
        <w:tc><w:tcPr><w:gridSpan w:val="2"/></w:tcPr><w:p><w:r><w:t>Категория</w:t></w:r><w:r><w:footnoteReference w:id="1"/></w:r></w:p></w:tc>
      </w:tr>
      <w:tr>
        <w:tc><w:p><w:r><w:t>Бюджет</w:t></w:r></w:p></w:tc>
        <w:tc><w:p><w:r><w:t>Условие</w:t></w:r></w:p></w:tc>
      </w:tr>
    </w:tbl>
    """
    raw = _make_docx(body, footnotes_xml=footnotes, rels_xml=rels)
    conv = convert_docx_bytes(raw)
    assert "about:blank" not in conv.markdown
    assert "[сайт ВШЭ](https://www.hse.ru/)" in conv.markdown
    assert "лет2" not in conv.markdown
    rendered = _render_pandoc_html(conv.markdown)
    assert verify_word_fidelity([raw], rendered) == []
    assert "Пояснение к таблице" in rendered


def test_escape_pandoc_text() -> None:
    assert escape_pandoc_text("a $b$ @c *d* _e_") == r"a \$b\$ \@c \*d\* \_e\_"


def test_parse_hse_page_active_and_expired() -> None:
    active_html = """
    <html><body>
      <h1>Положение о тесте</h1>
      <p>Дата принятия: 10.02.2025</p>
      <p>Вступил в силу: 01.09.2025</p>
      <a href="/data/xf/1/Порядок.docx">Скачать</a>
      <h2>Приложения к документу</h2>
      <a href="/data/xf/1/Приложение 1.docx">Приложение 1. Порядок действий</a>
      <span>(DOCX, 45 Кб)</span>
      <h2>Изменения</h2>
      <a href="/data/xf/2/Приказ.docx">О внесении изменений</a>
      <p>от 28.04.2026 № 6.18-01/280426-2</p>
    </body></html>
    """
    info = parse_hse_page("https://www.hse.ru/docs/123.html", active_html)
    assert info.status == "active"
    assert info.effective_date == "2025-09-01"
    assert info.last_amendment_date == "2026-04-28"
    assert info.download_url == "https://www.hse.ru/data/xf/1/Порядок.docx"
    assert len(info.appendices) == 1 and info.appendices[0].number == 1
    assert encode_url(info.download_url).endswith("%D0%9F%D0%BE%D1%80%D1%8F%D0%B4%D0%BE%D0%BA.docx")

    expired_html = """
    <html><body>
      <h1>Старое положение</h1>
      <p>Документ утратил силу</p>
      <a href="/data/xf/1/old.docx">Скачать</a>
    </body></html>
    """
    assert parse_hse_page("https://www.hse.ru/docs/1.html", expired_html).status == "expired"

    with pytest.raises(ValueError, match="Скачать"):
        parse_hse_page("https://www.hse.ru/docs/2.html", "<html><body><h1>No link</h1></body></html>")


def test_committed_legal_docs_are_consistent() -> None:
    manifest = yaml.safe_load((ROOT / "legal" / "manifest.yaml").read_text(encoding="utf-8"))
    lock = json.loads((ROOT / "legal" / "lock.json").read_text(encoding="utf-8"))
    docs = manifest["documents"]
    assert len(docs) == 12
    for entry in docs:
        slug = entry["slug"]
        assert slug in lock["documents"]
        md = (ROOT / "legal" / f"{slug}.md").read_text(encoding="utf-8")
        assert "about:blank" not in md
        ids = re.findall(r"\{#([a-zA-Z0-9_]+)\b|::: \{\.clause #([a-zA-Z0-9_]+)\b", md)
        flat_ids = [a or b for a, b in ids]
        assert len(flat_ids) == len(set(flat_ids)), f"Duplicate anchor IDs in legal/{slug}.md"
