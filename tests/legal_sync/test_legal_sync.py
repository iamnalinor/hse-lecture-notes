"""Focused tests for HSE legal docs sync, OOXML numbering, Pandoc escaping, and word fidelity."""

from __future__ import annotations

import io
import json
import re
import zipfile
from pathlib import Path

import pytest
import yaml

import sync_legal
from legal_sync.docx_to_md import convert_docx_bytes, escape_pandoc_text
from legal_sync.fidelity import verify_word_fidelity
from legal_sync.hse_page import encode_url, fetch_bytes, parse_hse_page
from legal_sync.ooxml_numbering import format_counter
from legal_sync.table_layout import TableCell, cell_content, scoring_table
from notes_build.legal import legal_catalog_data
from notes_build.site_data import search_index
from search_index.corpus import parse_legal_document
from search_index.site import legal_search_entries
from sync_legal import _render_pandoc_html, sha256_bytes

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
    # ZipInfo pins the entry time: with the current time, equal documents would differ between calls.
    with zipfile.ZipFile(buf, "w") as z:
        z.writestr(
            zipfile.ZipInfo("word/document.xml"),
            f"<w:document {W_DECL}><w:body>{body_xml}</w:body></w:document>",
        )
        if numbering_xml:
            z.writestr(
                zipfile.ZipInfo("word/numbering.xml"), f"<w:numbering {W_DECL}>{numbering_xml}</w:numbering>"
            )
        if styles_xml:
            z.writestr(zipfile.ZipInfo("word/styles.xml"), f"<w:styles {W_DECL}>{styles_xml}</w:styles>")
        if footnotes_xml:
            z.writestr(
                zipfile.ZipInfo("word/footnotes.xml"), f"<w:footnotes {W_DECL}>{footnotes_xml}</w:footnotes>"
            )
        if rels_xml:
            z.writestr(
                zipfile.ZipInfo("word/_rels/document.xml.rels"),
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
    assert "- []{.legal-list-label} а) подпункт альфа" in first.markdown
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


def test_committed_legal_docs_match_lock_and_have_unique_anchors() -> None:
    manifest = sync_legal.load_manifest()
    lock = json.loads(sync_legal.LOCK_PATH.read_text(encoding="utf-8"))
    docs = manifest["documents"]
    assert len(docs) == 12
    for entry in docs:
        slug = entry["slug"]
        assert slug in lock["documents"]
        raw = (sync_legal.LEGAL_DIR / f"{slug}.md").read_bytes()
        assert sha256_bytes(raw) == lock["documents"][slug]["markdown_sha256"]
        md = raw.decode("utf-8")
        title = yaml.safe_load(md.split("---", 2)[1])["title"]
        assert title == sync_legal._legal_title(
            lock["documents"][slug]["official_title"] or entry["short_title"]
        )
        assert "about:blank" not in md
        ids = re.findall(r"\{#([a-zA-Z0-9_]+)\b|::: \{\.clause #([a-zA-Z0-9_]+)\b", md)
        flat_ids = [a or b for a, b in ids]
        assert len(flat_ids) == len(set(flat_ids)), f"Duplicate anchor IDs in content/legal/{slug}.md"


def test_source_dates_and_appendix_sizes_stay_with_their_own_entry() -> None:
    page = parse_hse_page(
        "https://www.hse.ru/docs/1.html",
        """
        <p>Дата принятия: 31.02.2025</p><p><a href="/data/main.docx">Скачать</a></p>
        <p>Приложения к документу</p>
        <p><a href="/data/one.docx">Приложение 1</a> (DOCX, 10 Кб)</p>
        <p><a href="/data/two.docx">Приложение 2</a></p><p>(DOCX, 12 Кб)</p>
        <p>Изменения</p><p><a href="/data/change1.docx">Приказ</a></p>
        <p><a href="/data/change2.docx">Приказ от 01.03.2025 № 12</a></p>
        <p>Связанные документы (1)</p><p><a href="/data/unrelated.docx">Другое</a></p>
        """,
    )
    assert page.adopted_date is None
    assert [app.size for app in page.appendices] == ["DOCX, 10 Кб", "DOCX, 12 Кб"]
    assert [order.date for order in page.amendments] == [None, "2025-03-01"]


def test_source_load_is_limited_to_official_https_urls() -> None:
    with pytest.raises(ValueError, match="official HTTPS HSE URL"):
        fetch_bytes("https://example.net/data/file.docx")
    with pytest.raises(ValueError, match="official HTTPS HSE URL"):
        parse_hse_page(
            "https://www.hse.ru/docs/1.html",
            '<a href="https://example.net/data/file.docx">Скачать</a>',
        )


def test_word_letter_and_decimal_padding_formats() -> None:
    assert [format_counter(i, "lowerLetter") for i in (26, 27, 28, 53)] == ["z", "aa", "bb", "aaa"]
    assert format_counter(1, "decimalZero") == "01"
    with pytest.raises(ValueError, match="Unsupported OOXML numbering format"):
        format_counter(1, "unknown")


def test_word_fidelity_keeps_explicit_numbering_hard_breaks_and_unicode() -> None:
    raw = _make_docx(
        """
        <w:customXml><w:p><w:r><w:rPr><w:b/></w:rPr><w:t>3.1.</w:t></w:r>
        <w:r><w:t> Текст γ и м².</w:t><w:br/><w:t>Вторая строка.</w:t></w:r></w:p></w:customXml>
        """
    )
    rendered = _render_pandoc_html(convert_docx_bytes(raw).markdown)
    assert 'data-source-number="3.1"' in rendered
    assert "<br />" in rendered
    assert verify_word_fidelity([raw], rendered) == []
    assert verify_word_fidelity([raw], rendered.replace("γ", "")) == [("γ", 1)]


def test_scoring_rows_align_scores_without_printing_an_ordinal_twice() -> None:
    rows = [
        [TableCell(["№№ п.п."], 1, 1), TableCell(["Критерии"], 1, 1), TableCell(["Баллы"], 3, 1)],
        [
            TableCell(["1", "1"], 1, 2),
            TableCell(["Результаты:", "– международного уровня;", "– регионального уровня."], 1, 2),
            TableCell(["Победитель"], 1, 1),
            TableCell(["Призер (2-3 место)"], 1, 1),
            TableCell(["Участник"], 1, 1),
        ],
        [TableCell(["60", "20"], 1, 1), TableCell(["50", "10"], 1, 1), TableCell(["30", "-"], 1, 1)],
        [TableCell(["2", "2<sup>[4]</sup>"], 1, 1), TableCell(["Звания"], 1, 1), TableCell(["5"], 3, 1)],
    ]
    html = scoring_table(rows)
    assert html is not None
    assert '<td data-source-number="2">2<sup>[4]</sup></td>' in html
    assert '<th scope="row">международного уровня;</th><td>60</td><td>50</td><td>30</td>' in html
    assert '<th scope="row">регионального уровня.</th><td>20</td><td>10</td><td>-</td>' in html
    compiled = _render_pandoc_html(f"::: {{.clause #scores}}\n{html}\n:::\n\nТекст после таблицы")
    assert "</table>\n</div>\n<p>Текст после таблицы</p>" in compiled
    rows[2][2] = TableCell(["30"], 1, 1)
    assert scoring_table(rows) is None
    assert cell_content(["Документы:", "– справка", "– заявление"]) == (
        "Документы:<ul><li>справка</li><li>заявление</li></ul>"
    )


def test_scholarship_appendix_keeps_clause_boundaries_and_table_captions(tmp_path: Path) -> None:
    raw = _make_docx(
        """
        <w:p><w:r><w:t>3. Подтверждающими документами,</w:t></w:r></w:p>
        <w:p><w:r><w:t>являются:</w:t></w:r></w:p>
        <w:p><w:r><w:t>3.1.Диплом.</w:t></w:r></w:p>
        <w:p><w:r><w:t>4 Претенденты выбирают конкурс:</w:t></w:r></w:p>
        <w:p><w:r><w:t>4.1. Первый конкурс.</w:t></w:r></w:p>
        <w:p><w:r><w:t>а) письменная заявка;</w:t></w:r></w:p>
        <w:p><w:r><w:t>б) электронная заявка.</w:t></w:r></w:p>
        <w:p><w:pPr><w:jc w:val="right"/></w:pPr><w:r><w:t>Таблица 1</w:t></w:r></w:p>
        <w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:r><w:t>Количество баллов</w:t></w:r></w:p>
        <w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:r><w:t>за участие</w:t></w:r></w:p>
        <w:p/>
        <w:tbl><w:tr><w:tc><w:p><w:r><w:t>Участие</w:t></w:r></w:p></w:tc></w:tr></w:tbl>
        """
    )
    md = convert_docx_bytes(raw).markdown
    rendered = _render_pandoc_html(md)
    unwrapped = " ".join(rendered.split())
    assert "Подтверждающими документами, являются:" in rendered
    assert 'id="p_3_1" class="clause" data-number="3.1" data-source-number="3.1"' in unwrapped
    assert 'id="p_4" class="clause" data-number="4" data-source-number="4"' in rendered
    assert '<span class="legal-list-label"></span> а) письменная заявка;' in unwrapped
    assert 'id="sec_2" class="legal-table"' in rendered
    assert 'id="sec_1">Количество баллов</span> за участие' in unwrapped
    assert "<table>" in rendered
    assert verify_word_fidelity([raw], rendered) == []
    path = tmp_path / "scholarships.md"
    path.write_text(md, encoding="utf-8")
    doc, blocks = parse_legal_document(path, {"slug": "scholarships"}, 1)
    assert not doc.outline
    table = next(block for block in blocks if block.anchor_id == "sec_2")
    assert table.block_kind == "legal_section" and "Таблица 1" in table.title
    assert "| Участие |" in table.statement_tex
    result = next(
        entry
        for entry in legal_search_entries("scholarships", "Стипендии", "Стипендии", [], rendered)
        if entry["anchor"] == "sec_2"
    )
    assert result["heading"] == "Таблица 1" and "за участие" in result["text"]


def test_office_math_keeps_display_and_inline_expressions() -> None:
    raw = _make_docx(
        """
        <w:p><w:r><w:t>1. Формула:</w:t></w:r></w:p>
        <w:p xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math">
          <m:oMathPara><m:oMath><m:sSub><m:e><m:r><m:t>N</m:t></m:r></m:e>
            <m:sub><m:r><m:t>i</m:t></m:r></m:sub></m:sSub></m:oMath></m:oMathPara>
        </w:p>
        <w:p xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math">
          <w:r><w:t>Условие (</w:t></w:r><m:oMath><m:r><m:t>n≥3</m:t></m:r></m:oMath>
          <w:r><w:t>).</w:t></w:r>
        </w:p>
        """
    )
    markdown = convert_docx_bytes(raw).markdown
    assert "$$N_{i}$$" in markdown and r"($n \geq 3$)." in markdown
    html = _render_pandoc_html(markdown)
    assert html.count("<math ") == 2 and "<msub>" in html and "<mo>≥</mo>" in html
    entries = legal_search_entries("scholarships", "Стипендии", "Стипендии", [], html)
    clause_entry = next(entry for entry in entries if entry["anchor"] == "p_1")
    assert r"($n \geq 3$)." in clause_entry["text"]
    assert "N_{i}" not in clause_entry["text"] and "n≥3" not in clause_entry["text"]


def test_tracked_move_and_inline_appendix_prefix() -> None:
    raw = _make_docx(
        """
        <w:p><w:r><w:t>УТВЕРЖДЕНО</w:t></w:r></w:p>
        <w:p><w:r><w:t>Используемые обозначения и сокращения</w:t></w:r></w:p>
        <w:p><w:r><w:t>ПУД – программа учебной дисциплины.</w:t></w:r></w:p>
        <w:p><w:r><w:t>МООК (или МООС - Massive Open Online Courses) – массовый курс.</w:t></w:r></w:p>
        <w:p><w:r><w:t>1. Общие положения</w:t></w:r></w:p>
        <w:moveTo><w:p><w:r><w:t>1.1. Перенесенный пункт.</w:t></w:r></w:p></w:moveTo>
        <w:moveFrom><w:p><w:r><w:t>Старый пункт.</w:t></w:r></w:p></w:moveFrom>
        <w:p><w:r><w:t>Приложение 1</w:t></w:r></w:p>
        <w:p><w:r><w:t>1.1. Пункт в приложении.</w:t></w:r></w:p>
        """
    )
    conv = convert_docx_bytes(raw)
    assert conv.approval_lines == ["УТВЕРЖДЕНО"]
    assert "## Используемые обозначения и сокращения {#sec_glossary}" in conv.markdown
    assert '::: {.clause #term_pud term="ПУД"}' in conv.markdown
    assert 'term="МООК (или МООС - Massive Open Online Courses)"' in conv.markdown
    assert "Перенесенный пункт" in conv.markdown and "Старый пункт" not in conv.markdown
    assert '::: {.clause #p_1_1 number="1.1" source-number="1.1"}' in conv.markdown
    assert '::: {.clause #app_1_p_1_1 number="1.1" source-number="1.1"}' in conv.markdown
    rendered = _render_pandoc_html(conv.markdown)
    assert verify_word_fidelity([raw], rendered, omitted_texts=conv.approval_lines) == []


def test_search_catalog_includes_legal_clause_anchors(tmp_path: Path) -> None:
    folder = tmp_path / "legal" / "popatkus"
    folder.mkdir(parents=True)
    (folder / "fragment.html").write_text(
        '<div class="clause" id="p_4_12" data-number="4.12"><p>Пересдача</p></div>'
        '<section id="footnotes" class="footnotes"><ol><li id="fn1"><p>Сноска</p></li></ol></section>',
        encoding="utf-8",
    )
    catalog = {"documents": [{"slug": "popatkus", "short_title": "ПОПАТКУС", "title": "Положение"}]}
    hub, clause, footnotes = search_index(tmp_path, [], [], catalog)
    assert hub["course"] == clause["course"] == "legal"
    assert (clause["anchor"], clause["text"]) == ("p_4_12", "Пересдача")
    assert (footnotes["anchor"], footnotes["heading"]) == ("footnotes", "Сноски")


def test_appendix_stamp_tables_duplicate_title_and_template_form() -> None:
    raw = _make_docx(
        """
        <w:tbl><w:tr><w:tc>
          <w:p><w:r><w:t>Приложение 1</w:t></w:r></w:p>
          <w:p><w:r><w:t>к Положению о контроле</w:t></w:r></w:p>
        </w:tc></w:tr></w:tbl>
        <w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:r><w:rPr><w:b/></w:rPr><w:t>Порядок действий</w:t></w:r><w:r><w:footnoteReference w:id="1"/></w:r></w:p>
        <w:p><w:r><w:t>1. Первый пункт.</w:t></w:r></w:p>
        <w:tbl><w:tr><w:tc>
          <w:p><w:r><w:t>Приложение</w:t></w:r></w:p>
          <w:p><w:r><w:t>к Порядку действий</w:t></w:r></w:p>
        </w:tc></w:tr></w:tbl>
        <w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:r><w:rPr><w:b/></w:rPr><w:t>Образец заявления</w:t></w:r></w:p>
        <w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:r><w:rPr><w:b/></w:rPr><w:t>Заявление</w:t></w:r></w:p>
        <w:p><w:r><w:t>Я, студент.</w:t></w:r></w:p>
        """,
        footnotes_xml='<w:footnote w:id="1"><w:p><w:r><w:t>Уточнение.</w:t></w:r></w:p></w:footnote>',
    )
    conv = convert_docx_bytes(
        raw,
        id_prefix="app_1_",
        fn_prefix="app1_fn",
        heading_base_level=3,
        skip_title="Приложение 1. Порядок действий",
    )
    assert "<table>" not in conv.markdown
    assert "### Порядок действий" not in conv.markdown
    assert conv.merged_title_suffix == "[^app1_fn_1][]{#app_1_sec_1}"
    assert "[^app1_fn_1]: Уточнение." in conv.markdown
    assert "### Образец заявления {#app_1_sec_2}" in conv.markdown
    assert "### Заявление" not in conv.markdown
    assert "**Заявление**" in conv.markdown
    assert any("к Положению" in line for line in conv.approval_lines)
    assert any("к Порядку" in line for line in conv.approval_lines)


def test_incomplete_sync_report_does_not_claim_there_are_no_changes() -> None:
    report = sync_legal.format_report([], [], [("pud", "download failed")])
    assert "Проверка завершена не полностью." in report
    assert "Изменений не обнаружено." not in report


def test_appendix_title_stays_after_source_preamble() -> None:
    raw = _make_docx(
        """
        <w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Приложение</w:t></w:r></w:p>
        <w:p><w:r><w:t>к Регламенту перехода</w:t></w:r></w:p>
        <w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Категории мест</w:t></w:r></w:p>
        """,
        styles_xml='<w:style w:styleId="Heading1"><w:name w:val="heading 1"/></w:style>',
    )
    conv = convert_docx_bytes(
        raw, id_prefix="app_1_", heading_base_level=3, skip_title="Приложение 1. Категории мест"
    )
    assert conv.appendix_title_in_body
    assert not conv.merged_title_suffix
    assert conv.markdown.split("\n\n") == [
        "### Приложение {#app_1_sec_1}",
        "к Регламенту перехода",
        "### Категории мест {#app_1_sec_2}",
    ]


def test_parse_legal_document_strips_html_tables_from_index(tmp_path: Path) -> None:
    md_path = tmp_path / "popatkus.md"
    md_path.write_text(
        "---\ntitle: Положение\n---\n\n"
        "## Таблица {#sec_1}\n\n"
        '::: {.clause #p_1 number="1"}\n'
        "<table><thead><tr><th>Критерий</th><th>Балл</th></tr></thead>"
        "<tbody><tr><td>Ответ</td><td>10</td></tr></tbody></table>\n"
        ":::\n",
        encoding="utf-8",
    )
    _, blocks = parse_legal_document(md_path, {"slug": "popatkus", "short_title": "ПОПАТКУС"}, 1)
    clause = next(b for b in blocks if b.anchor_id == "p_1")
    assert "<table" not in clause.statement_tex and "<td" not in clause.statement_tex
    assert "Критерий | Балл" in clause.statement_tex
    assert "table" not in clause.lemmas and "tbody" not in clause.lemmas


def test_sync_legal_isolates_per_document_errors(tmp_path: Path, monkeypatch) -> None:
    saved: list[dict] = []
    report_path = tmp_path / "report.md"
    monkeypatch.setattr(
        sync_legal,
        "load_manifest",
        lambda: {
            "documents": [
                {"slug": "broken", "short_title": "Broken"},
                {"slug": "good", "short_title": "Good"},
            ]
        },
    )
    monkeypatch.setattr(sync_legal, "load_lock", lambda: {"documents": {}})
    monkeypatch.setattr(sync_legal, "save_lock", saved.append)

    def fake_sync_one(entry, prev_lock, *, update, force):
        if entry["slug"] == "broken":
            raise RuntimeError("HTTP 500")
        change = sync_legal.SyncChange("good", "Good", "обновлён", "https://hse.ru", "active", None, None, [])
        return {"status": "active"}, change

    monkeypatch.setattr(sync_legal, "sync_one", fake_sync_one)
    monkeypatch.setattr(sync_legal.sys, "argv", ["sync_legal.py", "--update", "--report", str(report_path)])

    assert sync_legal.main() == 1
    assert saved and "good" in saved[0]["documents"] and "broken" not in saved[0]["documents"]
    report = report_path.read_text(encoding="utf-8")
    assert "`broken`: HTTP 500" in report
    assert "`content/legal/good.md`" in report


def test_new_converter_with_the_same_result_changes_nothing(tmp_path: Path, monkeypatch) -> None:
    page = '<h1>Положение</h1><p>Вступил в силу: 01.09.2025</p><a href="/data/xf/1/doc.docx">Скачать</a>'
    word = {"text": "Первый пункт."}

    def fetch(url: str) -> bytes:
        if url.endswith(".docx"):
            return _make_docx(f"<w:p><w:r><w:t>{word['text']}</w:t></w:r></w:p>")
        return f"<html><body>{page}</body></html>".encode()

    monkeypatch.setattr(sync_legal, "fetch_bytes", fetch)
    monkeypatch.setattr(sync_legal, "LEGAL_DIR", tmp_path)
    monkeypatch.setattr(sync_legal, "ASSETS_DIR", tmp_path / "assets")
    entry = {
        "slug": "rules",
        "short_title": "Правила",
        "group": "study",
        "url": "https://www.hse.ru/docs/1.html",
    }

    def sync(lock, *, converter: str):
        monkeypatch.setattr(sync_legal, "_generator_hash", lambda _: converter)
        return sync_legal.sync_one(entry, lock, update=True, force=False)

    lock, change = sync(None, converter="old")
    assert change is not None
    assert sync(lock, converter="new") == (lock, None)

    # A converter that writes something else is a change.
    build = sync_legal.build_legal_markdown
    monkeypatch.setattr(sync_legal, "build_legal_markdown", lambda *args: build(*args) + "\nЕще строка.\n")
    _, change = sync(lock, converter="new")
    assert change is not None and change.reason == sync_legal.CONVERTER_CHANGED
    monkeypatch.setattr(sync_legal, "build_legal_markdown", build)

    # So is a new source document; its record takes the new converter too.
    word["text"] = "Другой пункт."
    record, change = sync(lock, converter="new")
    assert change is not None and "main .docx updated" in change.reason
    assert record["generator_sha256"] == "new"


def test_legal_title_is_normalized_at_sync_and_shared_by_both_indexes(tmp_path: Path) -> None:
    official = (
        "Правила перевода студентов Национального исследовательского университета «Высшая школа экономики» "
        'в Национальный исследовательский университет "Высшая школа экономики"'
    )
    expected = "Правила перевода студентов НИУ ВШЭ в НИУ ВШЭ"
    entry = {
        "slug": "transfer",
        "short_title": "Переводы",
        "group": "study",
        "url": "https://www.hse.ru/docs/1.html",
    }
    page = sync_legal.HsePageInfo(entry["url"], official, "https://www.hse.ru/file.docx")
    body = f"## 1. Общие положения {{#sec_1}}\n\n{official}\n"
    converted = sync_legal.ConvertedDocx(body, [], [])
    legal = tmp_path / "legal"
    legal.mkdir()
    path = legal / "transfer.md"
    path.write_text(sync_legal.build_legal_markdown(entry, page, converted, []), encoding="utf-8")
    manifest = {"groups": [{"id": "study", "title": "Учеба"}], "documents": [entry]}
    (legal / "manifest.yaml").write_text(yaml.safe_dump(manifest, allow_unicode=True), encoding="utf-8")
    lock = sync_legal._lock_record(entry, page, "hash", {})
    sync_legal.save_lock({"documents": {"transfer": lock}}, legal / "lock.json")

    doc, _ = parse_legal_document(path, entry, 1)
    assert doc.title == expected
    assert doc.body_tex == body.strip()
    assert lock["official_title"] == official

    catalog = legal_catalog_data(tmp_path)
    assert catalog["documents"][0]["title"] == expected
    fragment = legal / "transfer" / "fragment.html"
    fragment.parent.mkdir()
    fragment.write_text("<p>Текст документа</p>", encoding="utf-8")
    result = search_index(tmp_path, [], [], catalog)[0]
    assert result["text"] == official
    assert result["excerpt"] == expected
