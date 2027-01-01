"""What the DOCX converter must not lose or put in the wrong place."""

from __future__ import annotations

import hashlib
import re

import pytest

from legal_sync.docx_to_md import convert_docx_bytes
from legal_sync.fidelity import html_to_text, verify_word_fidelity
from search_index.corpus import parse_legal_document
from search_index.site import legal_search_entries
from sync_legal import HsePageInfo, _render_pandoc_html, build_legal_markdown
from tests.legal_sync.docx import make_docx, paragraph

PNG = b"\x89PNG\r\n\x1a\nfootnote"
PNG_NAME = f"{hashlib.sha1(PNG).hexdigest()[:12]}.png"
DRAWING = '<w:r><w:drawing><a:blip r:embed="rId1"/></w:drawing></w:r>'
IMAGE_REL = '<Relationship Id="rId1" Target="media/image1.png"/>'
FORMULA = "<m:oMath><m:r><m:t>x</m:t></m:r></m:oMath>"
CENTER = '<w:jc w:val="center"/>'


def losses(raw: bytes, markdown: str, omitted: list[str]) -> list[tuple[str, int]]:
    return verify_word_fidelity([raw], _render_pandoc_html(markdown), omitted_texts=omitted)


def test_unknown_first_line_stays_and_requisites_go() -> None:
    raw = make_docx(
        paragraph("УТВЕРЖДЕНО")
        + paragraph("ученым советом НИУ ВШЭ")
        + paragraph("протокол от 28.05.2025 № 8")
        + paragraph("ПОЛОЖЕНИЕ", properties=CENTER)
        + paragraph("о порядке подачи заявлений", properties=CENTER)
        + paragraph("Заявления принимаются до 20 июня")
        + paragraph("1. Первый пункт.")
    )
    conv = convert_docx_bytes(raw, document_title="Положение о порядке подачи заявлений НИУ ВШЭ")
    assert conv.approval_lines == [
        "УТВЕРЖДЕНО",
        "ученым советом НИУ ВШЭ",
        "протокол от 28.05.2025 № 8",
        "ПОЛОЖЕНИЕ",
        "о порядке подачи заявлений",
    ]
    assert conv.markdown.startswith("Заявления принимаются до 20 июня\n\n::: {.clause #p_1 ")
    assert losses(raw, conv.markdown, conv.approval_lines) == []


@pytest.mark.parametrize("numbered", [False, True])
def test_heading_keeps_its_formula(numbered: bool) -> None:
    numbering = """
    <w:abstractNum w:abstractNumId="1"><w:lvl w:ilvl="0"><w:numFmt w:val="decimal"/><w:lvlText w:val="%1."/></w:lvl></w:abstractNum>
    <w:num w:numId="1"><w:abstractNumId w:val="1"/></w:num>
    """
    properties = CENTER + ('<w:numPr><w:numId w:val="1"/></w:numPr>' if numbered else "")
    raw = make_docx(
        paragraph("1.1. Вводный пункт.") + paragraph("Коэффициент ", properties=properties, extra=FORMULA),
        numbering_xml=numbering,
    )
    markdown = convert_docx_bytes(raw).markdown
    assert f"## {'1. ' if numbered else ''}Коэффициент $x$ {{#sec_1}}" in markdown
    assert losses(raw, markdown, []) == []


def test_fidelity_reports_a_lost_formula() -> None:
    raw = make_docx(paragraph("Коэффициент ", extra=FORMULA))
    assert losses(raw, "Коэффициент $x$", []) == []
    assert losses(raw, "Коэффициент x", []) == [("formula x", 1)]
    assert losses(raw, "Коэффициент $y$", []) == [("formula x", 1)]


def test_block_alternate_content_is_not_silently_discarded():
    image = paragraph("", extra=DRAWING)
    raw = make_docx(
        paragraph("1. Пункт.")
        + '<mc:AlternateContent xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006">'
        + f'<mc:Choice Requires="a">{image}</mc:Choice><mc:Fallback>{image}</mc:Fallback></mc:AlternateContent>',
        rels_xml=IMAGE_REL,
        media={"image1.png": PNG},
    )
    with pytest.raises(ValueError, match="AlternateContent"):
        convert_docx_bytes(raw)


@pytest.mark.parametrize("text, label", [("", ""), ("", "Срок подачи"), ("Схема подачи ", "Срок подачи")])
@pytest.mark.parametrize("in_table", [False, True])
def test_footnote_with_an_image(text: str, label: str, in_table: bool) -> None:
    content = paragraph(label, extra='<w:r><w:footnoteReference w:id="1"/></w:r>')
    if in_table:
        # A cell with a line break is rendered as HTML, where footnotes are printed under the table.
        content = f"<w:tbl><w:tr><w:tc>{content}{paragraph('30 июня')}</w:tc></w:tr></w:tbl>"
    raw = make_docx(
        paragraph("1. Пункт.") + content,
        footnotes_xml=f'<w:footnote w:id="1">{paragraph(text, extra=DRAWING)}</w:footnote>',
        footnote_rels_xml=IMAGE_REL,
        media={"image1.png": PNG},
    )
    conv = convert_docx_bytes(raw)
    assert [(asset.filename, asset.data) for asset in conv.assets] == [(PNG_NAME, PNG)]
    html = _render_pandoc_html(conv.markdown)
    assert f'src="fig/{PNG_NAME}"' in html
    assert text.strip() in html
    assert losses(raw, conv.markdown, []) == []


def test_footnote_that_cannot_be_shown_stops_the_conversion() -> None:
    raw = make_docx(
        paragraph("1. Пункт", extra='<w:r><w:footnoteReference w:id="1"/></w:r>'),
        footnotes_xml='<w:footnote w:id="1"><w:p><w:r><w:object/></w:r></w:p></w:footnote>',
    )
    with pytest.raises(ValueError, match=r"footnotes\.xml: object"):
        convert_docx_bytes(raw)


def test_lower_case_line_with_a_dash_continues_the_definition() -> None:
    raw = make_docx(
        paragraph("Используемые понятия")
        + paragraph("Отдельные категории студентов – студенты с особым статусом:")
        + paragraph("студенты – участники СВО;")
        + paragraph("«Вышка» – НИУ ВШЭ.")
    )
    markdown = convert_docx_bytes(raw).markdown
    assert markdown.count(" term=") == 2
    assert "особым статусом:\n\nстуденты – участники СВО;\n:::" in markdown


@pytest.mark.parametrize(
    "heading", ["Термины, сокращения и определения", "1. Термины, сокращения и определения"]
)
def test_glossary_with_abbreviations_in_the_heading(heading: str) -> None:
    raw = make_docx(paragraph(heading, properties=CENTER) + paragraph("ОП – образовательная программа."))
    markdown = convert_docx_bytes(raw).markdown
    assert f"## {heading}[]{{#sec_1}} {{#sec_glossary}}" in markdown
    assert '::: {.clause #term_op term="ОП"}' in markdown


def test_text_after_an_enumeration_leaves_its_last_item() -> None:
    raw = make_docx(
        paragraph("4.1. Порядок включает:")
        + paragraph("4.1.1. составление плана;")
        + paragraph("4.1.2. издание приказа.")
        + paragraph("Решение сообщают студенту.")
        + paragraph("4.2.1. Декан рассматривает заявление.")
        + paragraph("Срок составляет три дня.")
    )
    markdown = convert_docx_bytes(raw).markdown
    assert "издание приказа.\n:::\n\nРешение сообщают студенту.\n\n:::" in markdown
    # The second paragraph of an ordinary clause stays inside.
    assert "рассматривает заявление.\n\nСрок составляет три дня.\n:::" in markdown


def test_subclause_numbers_without_a_full_stop() -> None:
    raw = make_docx(
        paragraph("4.4. Документы:")
        + paragraph("4.4.1 для отпуска – справка;")
        + paragraph("4.4.1.1 копия справки;")
        + paragraph("4.4.2 для ухода – свидетельство;")
        + paragraph("3.1.4 версия формы.")
    )
    markdown = convert_docx_bytes(raw).markdown
    for number in ("4.4.1", "4.4.1.1", "4.4.2"):
        anchor = number.replace(".", "_")
        assert f'::: {{.clause #p_{anchor} number="{number}" source-number="{number}"}}' in markdown
    assert "свидетельство;\n\n3.1.4 версия формы.\n:::" in markdown
    assert losses(raw, markdown, []) == []


@pytest.mark.parametrize(
    "text",
    [
        "НИУ ВШЭ устанавливает срок подачи заявлений до 20 июня.",
        "Решением комиссии студенту предоставляется вторая попытка.",
        "Приказом декана разрешается пересдача",
        "Решением ученого совета НИУ ВШЭ срок продлен",
    ],
)
def test_an_issuer_in_prose_does_not_make_a_stamp(text):
    raw = make_docx(paragraph(text) + paragraph("1. Первый пункт."))
    conv = convert_docx_bytes(raw)
    assert text in conv.markdown and not conv.approval_lines


@pytest.mark.parametrize("first", ["Утвержденный срок подачи заявления", "УТВЕРЖДЕНО"])
def test_a_mixed_table_is_kept_whole(first):
    last = "Не позднее 20 июня"
    raw = make_docx(
        f"<w:tbl><w:tr><w:tc>{paragraph(first)}</w:tc><w:tc>{paragraph(last)}</w:tc></w:tr></w:tbl>"
    )
    conv = convert_docx_bytes(raw)
    assert not conv.approval_lines
    assert first in conv.markdown and last in conv.markdown


@pytest.mark.parametrize(
    "extra,rels",
    [
        ("<w:r><w:object/></w:r>", None),
        (DRAWING, None),
        (DRAWING, IMAGE_REL),
        ("<w:r><w:drawing/></w:r>", None),
        (DRAWING.replace("/>", '/><a:blip r:embed="missing"/>'), IMAGE_REL),
    ],
)
def test_text_cannot_mask_an_unsupported_footnote_object(extra, rels):
    raw = make_docx(
        paragraph("1. Пункт", extra='<w:r><w:footnoteReference w:id="1"/></w:r>'),
        footnotes_xml=f'<w:footnote w:id="1">{paragraph("См. схему", extra=extra)}</w:footnote>',
        footnote_rels_xml=rels,
        media={"image1.png": PNG} if "missing" in extra else None,
    )
    with pytest.raises(ValueError, match=r"Footnote 1|footnotes\.xml"):
        convert_docx_bytes(raw)


@pytest.mark.parametrize("altered", ["n<3", "n-3", "n+3", r"n\geq"])
def test_formula_fidelity_includes_relations_and_arithmetic(altered):
    raw = make_docx(paragraph("", extra=FORMULA.replace(">x<", ">n≥3<")))
    assert losses(raw, r"$n\geq 3$", []) == []
    assert losses(raw, f"${altered}$", [])


@pytest.mark.parametrize("extra", [DRAWING, "<w:r><w:object/></w:r>"])
def test_a_broken_body_object_is_not_silently_removed(extra):
    raw = make_docx(paragraph("См. схему", extra=extra))
    with pytest.raises(ValueError, match="object"):
        convert_docx_bytes(raw)


def test_a_phrase_from_the_title_alone_is_not_a_title():
    raw = make_docx(paragraph("Срок подачи заявления") + paragraph("1. Первый пункт."))
    conv = convert_docx_bytes(raw, document_title="Положение о том, как определяется срок подачи заявления")
    assert "Срок подачи заявления" in conv.markdown


def test_a_second_cell_cannot_be_excused_as_an_appendix_stamp():
    raw = make_docx(
        f"<w:tbl><w:tr><w:tc>{paragraph('Приложение 1')}</w:tc><w:tc>{paragraph('к Положению прилагается перечень')}</w:tc></w:tr></w:tbl>"
    )
    conv = convert_docx_bytes(raw)
    assert "прилагается перечень" in conv.markdown


def test_a_multiplication_sign_that_pandoc_prints_as_a_bullet_is_not_lost():
    raw = make_docx(paragraph("", extra=FORMULA.replace(">x<", ">a∙b<")))
    assert losses(raw, "$a \\bullet b$", []) == []
    assert losses(raw, "$a b$", [])


def table(*cells: str) -> str:
    return "<w:tbl>" + "".join(f"<w:tr><w:tc>{cell}</w:tc></w:tr>" for cell in cells) + "</w:tbl>"


def test_approval_table_that_starts_with_an_appendix_number_is_left_out():
    amendments = (
        "с изменениями, утвержденными ученым советом НИУ ВШЭ 25.02.2026, протокол № 4, введенными в действие "
        "приказом НИУ ВШЭ от 31.03.2026 № 6.18-01/310326-8, приказом НИУ ВШЭ от 28.04.2026"
    )
    raw = make_docx(
        table(
            paragraph("Приложение 2")
            + paragraph("к приказу НИУ ВШЭ")
            + paragraph("от 19.03.2025 № 6.18-01/190325-4"),
            paragraph("УТВЕРЖДЕНО")
            + paragraph("ученым советом НИУ ВШЭ")
            + paragraph("(протокол от 26.02.2025 № 3)")
            + paragraph(amendments),
        )
        + paragraph("Положение о контроле", properties=CENTER)
        + paragraph("Москва, 2025", properties=CENTER)
        + paragraph("Раздел 1. Общие положения")
        + paragraph("1. Первый пункт.")
    )
    conv = convert_docx_bytes(raw, document_title="Положение о контроле")
    assert conv.markdown.startswith("## Раздел 1. Общие положения {#sec_1}")
    assert amendments in conv.approval_lines
    assert losses(raw, conv.markdown, conv.approval_lines) == []


def test_amendment_line_with_anything_else_stays():
    text = "с изменениями, внесенными приказом НИУ ВШЭ от 16.04.2026 № 1, и действует до 20 июня"
    conv = convert_docx_bytes(make_docx(paragraph(text) + paragraph("1. Первый пункт.")))
    assert text in conv.markdown and not conv.approval_lines


@pytest.mark.parametrize(
    "lines",
    [
        ["Заявления принимаются до", "20 июня 2026 года"],
        ["Приложение 1", "01.02.2025", "Приложение 2", "01.04.2026"],
        ["Приложение", "Утверждено", "Приложение 1", "01.02.2025", "Приложение 2", "01.04.2026"],
        ["Приложение 1", "к приказу", "Приложение 2", "к Положению"],
        ["Номер договора:", "№ 5"],
        ["Место подачи заявлений:", "Москва, 2026"],
    ],
)
@pytest.mark.parametrize("columns", [0, 1, 2])
def test_requisites_outside_a_whole_stamp_stay(lines, columns):
    """Dates, numbers and appendix labels are content unless they are parts of one stamp."""
    cells = [f"<w:tc>{paragraph(line)}</w:tc>" for line in lines]
    rows = [cells[i : i + columns] for i in range(0, len(cells), columns)] if columns else []
    body = "<w:tbl>" + "".join(f"<w:tr>{''.join(row)}</w:tr>" for row in rows) + "</w:tbl>"
    if not columns:
        body = "".join(map(paragraph, lines))
    raw = make_docx(
        paragraph("Перечень приложений", properties=CENTER) + body + paragraph("1. Студент подает заявление.")
    )
    conv = convert_docx_bytes(raw)
    assert not conv.approval_lines
    assert losses(raw, conv.markdown, []) == []


APPROVED = "УТВЕРЖДЕНО приказом НИУ ВШЭ от 12.02.2025 № 6.18-01/120225-3"


@pytest.mark.parametrize(
    "item",
    ["к приказу НИУ ВШЭ от 12.02.2025 № 6.18-01/120225-3", APPROVED],
)
@pytest.mark.parametrize("in_table", [False, True])
def test_a_list_of_orders_after_the_title_stays(item, in_table):
    title = "Перечень приложений, утративших силу"
    items = [f"Приложение {n} {item}" for n in (1, 2)]
    body = table(*map(paragraph, items)) if in_table else "".join(map(paragraph, items))
    raw = make_docx(paragraph(title, properties=CENTER) + body)
    conv = convert_docx_bytes(raw, document_title=title)
    assert conv.approval_lines == [title]
    html = " ".join(_render_pandoc_html(conv.markdown).split())
    assert all(text in html for text in items)


def test_an_order_without_an_approval_and_a_second_stamp_stay():
    order = "Приложение 1 к приказу НИУ ВШЭ от 12.02.2025 № 6.18-01/120225-3"
    conv = convert_docx_bytes(make_docx(paragraph(order)))
    assert "к приказу" in conv.markdown and not conv.approval_lines
    conv = convert_docx_bytes(make_docx(paragraph(APPROVED) + paragraph(APPROVED)))
    assert conv.approval_lines == [APPROVED] and "УТВЕРЖДЕНО" in conv.markdown


@pytest.mark.parametrize("before", ["", "Место подачи заявлений:"])
def test_a_centered_word_of_the_title_stays(before):
    raw = make_docx(
        paragraph(before, properties=CENTER)
        + paragraph("Москва", properties=CENTER)
        + paragraph("1. Студент подает заявление.")
    )
    conv = convert_docx_bytes(raw, document_title="Регламент перехода студентов НИУ ВШЭ (Москва)")
    assert "Москва" in conv.markdown and not conv.approval_lines


def test_appendix_label_printed_as_a_heading_does_not_make_an_empty_section():
    heading = '<w:pStyle w:val="1"/>'
    raw = make_docx(
        paragraph("Приложение", properties=heading)
        + paragraph("к Положению об аттестации студентов НИУ ВШЭ")
        + paragraph("Порядок пересдач", properties=CENTER)
        + paragraph("Раздел 1. Сроки")
        + paragraph("1. Первый пункт."),
        styles_xml='<w:style w:type="paragraph" w:styleId="1"><w:name w:val="heading 1"/></w:style>',
    )
    conv = convert_docx_bytes(
        raw, appendix_number=1, skip_title="Приложение 1. Порядок пересдач", parent_titles=(PARENT,)
    )
    assert conv.markdown.startswith("## Раздел 1. Сроки {#app_1_sec_3}")
    assert conv.merged_title_suffix == "[]{#app_1_sec_1}[]{#app_1_sec_2}"
    assert losses(raw, conv.markdown, conv.approval_lines) == []


def test_text_right_after_a_stamp_stays():
    stamp = ["Приложение", "к приказу НИУ ВШЭ", "от 15.12.2025", "№ 6.18-01/151225-4", "УТВЕРЖДЕНЫ"]
    stamp += ["ученым советом НИУ ВШЭ", "(протокол от 26.11.2025 № 12)"]
    raw = make_docx("".join(map(paragraph, [*stamp, "01.09.2026", "1. Первый пункт."])))
    conv = convert_docx_bytes(raw)
    assert conv.approval_lines == stamp
    assert conv.markdown.startswith("01.09.2026")


PARENT = "Положение об аттестации студентов НИУ ВШЭ"


@pytest.mark.parametrize("in_table", [False, True])
@pytest.mark.parametrize("tail", ["", " и перечень документов"])
def test_appendix_stamp_goes_only_with_the_exact_parent_title(in_table, tail):
    stamp = [
        paragraph("Приложение 5"),
        paragraph("к Положению об аттестации"),
        paragraph(f"студентов НИУ ВШЭ{tail}"),
    ]
    if not in_table:
        stamp[1:] = [paragraph(f"к Положению об аттестации студентов НИУ ВШЭ{tail}")]
    raw = make_docx(
        (table(*stamp) if in_table else "".join(stamp))
        + paragraph("Порядок пересдач", properties=CENTER)
        + paragraph("1. Первый пункт.")
    )
    conv = convert_docx_bytes(
        raw, appendix_number=5, skip_title="Приложение 5. Порядок пересдач", parent_titles=(PARENT,)
    )
    assert ("к Положению" in conv.markdown) == bool(tail)
    assert losses(raw, conv.markdown, conv.approval_lines) == []


def test_cover_page_year_and_bold_line_break_are_left_out():
    raw = make_docx(
        paragraph("Москва", properties=CENTER)
        + paragraph("2025", properties=CENTER)
        + "<w:p><w:r><w:rPr><w:b/></w:rPr><w:br/></w:r></w:p>"
        + paragraph("Раздел 1. Общие положения")
        + paragraph("1. Первый пункт.")
    )
    conv = convert_docx_bytes(raw, document_title="Порядок НИУ ВШЭ (Москва)")
    assert conv.markdown.startswith("## Раздел 1. Общие положения {#sec_1}")
    assert conv.approval_lines == ["Москва", "2025"]


@pytest.mark.parametrize("number", ["5000", "2025"])
def test_number_alone_before_the_body_stays(number):
    raw = make_docx(
        paragraph("Размер стипендии в рублях:") + paragraph(number) + paragraph("1. Общие положения.")
    )
    conv = convert_docx_bytes(raw)
    assert number in conv.markdown and not conv.approval_lines


@pytest.mark.parametrize("date", ["", "01.02.2025"])
def test_list_of_appendices_in_a_table_stays(date):
    raw = make_docx(
        paragraph("Сроки подачи заявлений", properties=CENTER)
        + table(*(paragraph(f"Приложение {n}") + paragraph(date) for n in (1, 2, 3)))
        + paragraph("1. Первый пункт.")
    )
    conv = convert_docx_bytes(raw)
    assert "Приложение 3" in conv.markdown and not conv.approval_lines


@pytest.mark.parametrize("tail", ["", " прилагается перечень документов"])
def test_stamp_of_an_appendix_inside_the_document_goes_only_with_the_exact_title(tail):
    stamp = f"к Положению об аттестации студентов НИУ ВШЭ{tail}"
    raw = make_docx(
        paragraph("1. Первый пункт.")
        + paragraph("Приложение 1", properties=CENTER)
        + paragraph(stamp)
        + paragraph("Форма заявления.")
        + table(paragraph("Приложение 2") + paragraph(stamp))
    )
    conv = convert_docx_bytes(raw, document_title=PARENT)
    assert conv.markdown.count("к Положению") == (2 if tail else 0)
    assert "## Приложение 1 {#sec_1}" in conv.markdown
    assert ("## Приложение 2 {#sec_2}" in conv.markdown) == (not tail)
    assert "Приложение 2" in conv.markdown
    assert losses(raw, conv.markdown, conv.approval_lines) == []


@pytest.mark.parametrize("in_table", [False, True])
def test_appendix_label_and_its_title_make_one_section(tmp_path, in_table):
    def stamp(number: int) -> str:
        lines = [f"Приложение {number}", "к Положению об аттестации", "студентов НИУ ВШЭ"]
        paragraphs = [paragraph(line) for line in lines]
        return table(*paragraphs) if in_table else "".join(paragraphs)

    raw = make_docx(
        paragraph("1. Первый пункт.")
        + stamp(1)
        + paragraph("")
        + paragraph("Порядок пересдач", properties=CENTER)
        + paragraph("Пересдачи идут в январе.")
        + stamp(2)
        + paragraph("Форма заявления.")
        + stamp(3)
        + paragraph("1. Общие положения", properties=CENTER)
    )
    conv = convert_docx_bytes(raw, document_title=PARENT)
    assert "к Положению" not in conv.markdown
    assert losses(raw, conv.markdown, conv.approval_lines) == []
    html = _render_pandoc_html(conv.markdown)
    assert [html.count(f'id="sec_{n}"') for n in range(1, 6)] == [1] * 5
    path = tmp_path / "doc.md"
    path.write_text(f"---\ntitle: Документ\n---\n\n{conv.markdown}\n", encoding="utf-8")
    outline = parse_legal_document(path, {"slug": "doc", "short_title": "Документ"}, 1)[0].outline
    assert [(item["id"], item["title"]) for item in outline] == [
        ("sec_1", "Приложение 1. Порядок пересдач"),
        ("sec_3", "Приложение 2"),
        ("sec_4", "Приложение 3"),
        ("sec_5", "1. Общие положения"),
    ]


@pytest.mark.parametrize("in_table", [False, True])
def test_appendix_file_leaves_out_only_its_own_label(in_table):
    def stamp(number: int) -> str:
        lines = paragraph(f"Приложение {number}"), paragraph("к Положению об аттестации студентов НИУ ВШЭ")
        return table(*lines) if in_table else "".join(lines)

    raw = make_docx(stamp(5) + stamp(6) + paragraph("Форма заявления."))
    conv = convert_docx_bytes(
        raw, appendix_number=5, skip_title="Приложение 5. Порядок пересдач", parent_titles=(PARENT,)
    )
    assert "Приложение 6" in conv.markdown and "Приложение 5" not in conv.markdown
    assert losses(raw, conv.markdown, conv.approval_lines) == []


@pytest.mark.parametrize("in_table", [False, True])
@pytest.mark.parametrize("title", ["Приложение 1", "Приложение 1 Порядок пересдач", "Приложение 1. Порядок"])
@pytest.mark.parametrize("number", [1, 2])
def test_label_with_the_number_of_another_appendix_stays(in_table, title, number):
    lines = paragraph(f"Приложение {number}"), paragraph("к Положению об аттестации студентов НИУ ВШЭ")
    raw = make_docx((table(*lines) if in_table else "".join(lines)) + paragraph("Форма заявления."))
    conv = convert_docx_bytes(raw, appendix_number=1, skip_title=title, parent_titles=(PARENT,))
    assert ("Приложение 2" in conv.markdown) == (number == 2)
    assert "Приложение 1" not in conv.markdown and "к Положению" not in conv.markdown


@pytest.mark.parametrize("in_table", [False, True])
@pytest.mark.parametrize("appendix_number,stays", [(None, False), (1, True), (2, False)])
def test_approval_with_the_number_of_another_appendix_stays(in_table, appendix_number, stays):
    lines = [paragraph("Приложение 2"), paragraph("УТВЕРЖДЕНО"), paragraph(APPROVED.partition(" ")[2])]
    raw = make_docx(
        (table(*lines) if in_table else "".join(lines)) + paragraph("1. Студент подает заявление.")
    )
    conv = convert_docx_bytes(raw, appendix_number=appendix_number, parent_titles=(PARENT,))
    assert ("Приложение 2" in conv.markdown) == stays
    assert ("УТВЕРЖДЕНО" in conv.markdown) == stays
    assert losses(raw, conv.markdown, conv.approval_lines) == []


APPENDIX_NUMBERING = """
<w:abstractNum w:abstractNumId="1">
  <w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="decimal"/><w:lvlText w:val="Приложение %1"/></w:lvl>
</w:abstractNum>
<w:num w:numId="1"><w:abstractNumId w:val="1"/></w:num>
"""
NUMBERED = '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr>'
NUMBERED_STYLE = f'<w:style w:type="paragraph" w:styleId="Label"><w:pPr>{NUMBERED}</w:pPr></w:style>'


@pytest.mark.parametrize("in_table", [False, True])
@pytest.mark.parametrize("properties", [NUMBERED, '<w:pStyle w:val="Label"/>'])
def test_stamp_with_a_number_printed_by_word_stays(in_table, properties):
    def form(name: str) -> str:
        lines = paragraph("УТВЕРЖДЕНО", properties=properties), paragraph(APPROVED.partition(" ")[2])
        return (table(*lines) if in_table else "".join(lines)) + paragraph(f"Форма {name}.")

    raw = make_docx(
        form("заявления") + form("протокола"), numbering_xml=APPENDIX_NUMBERING, styles_xml=NUMBERED_STYLE
    )
    conv = convert_docx_bytes(raw, appendix_number=5, skip_title="Альбом форм", parent_titles=(PARENT,))
    html = _render_pandoc_html(conv.markdown)
    labels = [html.index(text) for text in ("Приложение 1", "заявления", "Приложение 2", "протокола")]
    assert labels == sorted(labels)
    assert conv.approval_lines == []


def test_blank_numbered_paragraph_takes_a_number():
    raw = make_docx(
        "".join(
            paragraph(text, properties=NUMBERED) for text in ("Форма заявления.", "", "Форма протокола.")
        ),
        numbering_xml=APPENDIX_NUMBERING,
    )
    html = _render_pandoc_html(convert_docx_bytes(raw).markdown)
    assert "Приложение 1 Форма" in html and "Приложение 3 Форма" in html


def test_number_printed_by_word_may_be_a_whole_paragraph():
    names = ("заявления", "протокола")
    raw = make_docx(
        paragraph("1.1. Формы приведены ниже.")
        + "".join(
            paragraph("", properties=NUMBERED) + paragraph(f"Форма {name}", properties=CENTER)
            for name in names
        ),
        numbering_xml=APPENDIX_NUMBERING,
    )
    markdown = convert_docx_bytes(raw).markdown
    assert "## Приложение 1. Форма заявления" in markdown
    assert "## Приложение 2. Форма протокола" in markdown


@pytest.mark.parametrize("space", [" ", ""])
def test_number_that_the_next_paragraph_repeats_as_text_is_printed_once(space):
    raw = make_docx(
        paragraph("", properties=NUMBERED) + paragraph(f"Приложение 1{space}содержит форму заявления."),
        numbering_xml=APPENDIX_NUMBERING,
    )
    assert convert_docx_bytes(raw).markdown.count("Приложение 1") == 1


@pytest.mark.parametrize("lines", [1, 2])
def test_table_column_with_only_numbers_printed_by_word_keeps_them(lines):
    rows = "".join(
        f"<w:tr><w:tc>{paragraph('', properties=NUMBERED)}</w:tc>"
        f"<w:tc>{paragraph(name) * lines}</w:tc></w:tr>"
        for name in ("Заявление", "Справка")
    )
    raw = make_docx(f"<w:tbl>{rows}</w:tbl>", numbering_xml=APPENDIX_NUMBERING)
    html = _render_pandoc_html(convert_docx_bytes(raw).markdown)
    cells = [html.index(text) for text in ("Приложение 1", "Заявление", "Приложение 2", "Справка")]
    assert cells == sorted(cells)


@pytest.mark.parametrize("in_table", [False, True])
def test_stamp_in_a_table_with_a_blank_numbered_paragraph_stays(in_table):
    label = paragraph("Приложение 3") + paragraph(f"к {PARENT}")
    stamp = table(paragraph("", properties=NUMBERED), label) if in_table else label
    raw = make_docx(paragraph("Текст.") + stamp + paragraph("Форма."), numbering_xml=APPENDIX_NUMBERING)
    conv = convert_docx_bytes(raw, document_title=PARENT, parent_titles=(PARENT,))
    assert ("Приложение 1" in conv.markdown) == in_table


@pytest.mark.parametrize("in_table", [False, True])
def test_list_in_a_footnote_keeps_its_numbers_and_items(in_table):
    items = ("жюри из разных стран;", "участники из разных стран.")
    numbered = "".join(paragraph(text, properties=NUMBERED) for text in items)
    note = paragraph("Требования:") + numbered + paragraph("Иное решает комиссия.")
    reference = paragraph("Конкурс", extra='<w:r><w:footnoteReference w:id="2"/></w:r>')
    raw = make_docx(
        paragraph("Форма.", properties=NUMBERED) + (table(reference) if in_table else reference),
        numbering_xml=APPENDIX_NUMBERING,
        footnotes_xml=f'<w:footnote w:id="2">{note}</w:footnote>',
    )
    html = " ".join(_render_pandoc_html(convert_docx_bytes(raw).markdown).split())
    lines = ("Требования:", f"Приложение 1 {items[0]}", f"Приложение 2 {items[1]}", "Иное решает")
    assert "<br /> ".join(lines) in html


@pytest.mark.parametrize("lines", [1, 2])
@pytest.mark.parametrize("level", ["paragraph", "cell", "row"])
def test_number_inside_a_content_control_of_a_table_stays(level, lines):
    def control(xml: str, wrapped: str) -> str:
        return f"<w:sdt><w:sdtContent>{xml}</w:sdtContent></w:sdt>" if wrapped == level else xml

    number = control(paragraph("", properties=NUMBERED), "paragraph")
    cell = control(f"<w:tc>{number}</w:tc>", "cell")
    first = control(f"<w:tr>{cell}<w:tc>{paragraph('Заявление') * lines}</w:tc></w:tr>", "row")
    second = (
        f"<w:tr><w:tc>{paragraph('', properties=NUMBERED)}</w:tc><w:tc>{paragraph('Согласие')}</w:tc></w:tr>"
    )
    raw = make_docx(f"<w:tbl>{first}{second}</w:tbl>", numbering_xml=APPENDIX_NUMBERING)
    words = html_to_text(_render_pandoc_html(convert_docx_bytes(raw).markdown)).split()
    assert " ".join(words) == f"Приложение 1 {'Заявление ' * lines}Приложение 2 Согласие"


def test_table_inside_a_cell_stops_the_conversion():
    with pytest.raises(ValueError, match="inside a table cell"):
        convert_docx_bytes(make_docx(table(table(paragraph("Форма")) + paragraph(""))))


@pytest.mark.parametrize("in_table", [False, True])
def test_stamp_does_not_take_a_footnote_with_an_image(in_table):
    lines = (
        paragraph("Приложение 1"),
        paragraph(f"к {PARENT}"),
        paragraph("", extra='<w:r><w:footnoteReference w:id="1"/></w:r>'),
    )
    raw = make_docx(
        paragraph("1. Первый пункт.") + (table(*lines) if in_table else "".join(lines)) + paragraph("Форма."),
        footnotes_xml=f'<w:footnote w:id="1">{paragraph("", extra=DRAWING)}</w:footnote>',
        footnote_rels_xml=IMAGE_REL,
        media={"image1.png": PNG},
    )
    conv = convert_docx_bytes(raw, document_title=PARENT)
    assert f'src="fig/{PNG_NAME}"' in _render_pandoc_html(conv.markdown)


@pytest.mark.parametrize("tag", ["del", "moveFrom"])
def test_footnote_removed_by_a_tracked_change_does_not_count(tag):
    def reference(number: int) -> str:
        return f'<w:r><w:footnoteReference w:id="{number}"/></w:r>'

    raw = make_docx(
        paragraph("Первый.", extra=f"<w:{tag}>{reference(1)}</w:{tag}>")
        + paragraph("Второй.", extra=reference(2)),
        numbering_xml=APPENDIX_NUMBERING,
        footnotes_xml="".join(
            f'<w:footnote w:id="{n}">{paragraph(text, properties=NUMBERED)}</w:footnote>'
            for n, text in ((1, "Удаленная сноска."), (2, "Действующая сноска."))
        ),
    )
    conv = convert_docx_bytes(raw)
    assert "Приложение 1 Действующая" in conv.markdown and "Удаленная" not in conv.markdown
    assert losses(raw, conv.markdown, conv.approval_lines) == []


def test_typed_mark_and_a_square_stay_superscript():
    digit = '<w:r><w:rPr><w:vertAlign w:val="superscript"/></w:rPr><w:t>2</w:t></w:r>'
    text = '<w:r><w:t xml:space="preserve"> Мероприятие в зале 40 м</w:t></w:r>'
    raw = make_docx(f"<w:p>{digit}{text}{digit}</w:p>")
    conv = convert_docx_bytes(raw)
    assert "<sup>2</sup> Мероприятие в зале 40 м<sup>2</sup>" in _render_pandoc_html(conv.markdown)
    assert losses(raw, conv.markdown, []) == []


def test_footnotes_are_not_indexed_as_the_last_section(tmp_path):
    note = "".join(map(paragraph, ("Например, расчет:", "425 000 + 450 000 рублей.")))
    raw = make_docx(
        paragraph("1. Стоимость.", extra='<w:r><w:footnoteReference w:id="1"/></w:r>')
        + paragraph("Приложение 4", properties=CENTER)
        + paragraph("Форма заявления студента о снижении стоимости обучения. " * 5),
        footnotes_xml=f'<w:footnote w:id="1">{note}</w:footnote>',
    )
    path = tmp_path / "doc.md"
    path.write_text(f"---\ntitle: Документ\n---\n\n{convert_docx_bytes(raw).markdown}\n", encoding="utf-8")
    assert "425 000" in path.read_text(encoding="utf-8")
    _, blocks = parse_legal_document(path, {"slug": "doc", "short_title": "Документ"}, 1)
    assert any("Форма заявления" in block.statement_tex for block in blocks)
    assert not any("425 000" in block.statement_tex for block in blocks)


@pytest.mark.parametrize("numbered_label", [False, True])
def test_table_caption_with_a_number_printed_by_word_keeps_it(numbered_label):
    raw = make_docx(
        paragraph("Таблица 1", properties=NUMBERED if numbered_label else "")
        + paragraph("Баллы", properties=CENTER + ("" if numbered_label else NUMBERED))
        + table(paragraph("Оценка")),
        numbering_xml=APPENDIX_NUMBERING,
    )
    assert "Приложение 1" in _render_pandoc_html(convert_docx_bytes(raw).markdown)


@pytest.mark.parametrize("in_table", [False, True])
def test_label_of_an_appendix_inside_an_appendix_file_stays(in_table):
    def form(number: int, text: str) -> str:
        lines = paragraph(f"Приложение {number}"), paragraph("к Альбому форм")
        return (table(*lines) if in_table else "".join(lines)) + paragraph(text)

    raw = make_docx(
        paragraph("Альбом форм", properties=CENTER)
        + form(1, "Форма заявления.")
        + form(2, "Форма протокола.")
    )
    conv = convert_docx_bytes(raw, appendix_number=1, skip_title="Альбом форм", parent_titles=(PARENT,))
    headings = [line.partition(" {")[0] for line in conv.markdown.splitlines() if line.startswith("#")]
    assert headings == ["## Приложение 1", "## Приложение 2"]
    assert losses(raw, conv.markdown, conv.approval_lines) == []


@pytest.mark.parametrize("in_table", [False, True])
def test_a_stamp_that_is_too_long_stays(in_table):
    decisions = ", приказом НИУ ВШЭ от 28.04.2026" * 70
    lines = (
        paragraph(APPROVED),
        paragraph(f"с изменениями, утвержденными приказом НИУ ВШЭ от 25.02.2026{decisions}"),
    )
    raw = make_docx((table(*lines) if in_table else "".join(lines)) + paragraph("1. Первый пункт."))
    conv = convert_docx_bytes(raw)
    assert "с изменениями" in conv.markdown
    assert losses(raw, conv.markdown, conv.approval_lines) == []


@pytest.mark.parametrize(
    "text,html",
    [
        ("<w:br/><w:t>Заявление</w:t>", "Срок:<br />\n<strong>Заявление</strong> до июня."),
        ("<w:t>Заявление</w:t><w:br/>", "Срок: <strong>Заявление</strong><br />\nдо июня."),
    ],
)
def test_line_break_at_the_edge_of_bold_text(text, html):
    raw = make_docx(
        '<w:p><w:r><w:t xml:space="preserve">Срок: </w:t></w:r>'
        f"<w:r><w:rPr><w:b/></w:rPr>{text}</w:r>"
        '<w:r><w:t xml:space="preserve"> до июня.</w:t></w:r></w:p>'
    )
    assert html in _render_pandoc_html(convert_docx_bytes(raw).markdown)


@pytest.mark.parametrize("in_table", [False, True])
def test_stamp_with_a_line_break_inside_a_paragraph_is_recognised(in_table):
    stamp = (
        "<w:p><w:r><w:t>Приложение 2</w:t><w:br/>"
        "<w:t>к Положению об аттестации студентов НИУ ВШЭ</w:t></w:r></w:p>"
    )
    raw = make_docx(
        paragraph("1. Первый пункт.") + (table(stamp) if in_table else stamp) + paragraph("Форма заявления.")
    )
    conv = convert_docx_bytes(raw, document_title=PARENT)
    assert "Первый пункт.\n:::\n\n## Приложение 2 {#sec_1}\n\nФорма заявления." in conv.markdown
    assert losses(raw, conv.markdown, conv.approval_lines) == []


@pytest.mark.parametrize("lines", [("Москва", "2025"), ("Приложение 1", f"к {PARENT}")])
@pytest.mark.parametrize("in_table", [False, True])
def test_lines_far_apart_are_not_one_stamp(lines, in_table):
    body = paragraph(lines[0]) + paragraph("") * 200 + paragraph(lines[1])
    raw = make_docx(table(body) if in_table else body)
    conv = convert_docx_bytes(raw, document_title=PARENT)
    assert lines[1] in conv.markdown and not conv.approval_lines


def test_text_before_the_next_subclause_belongs_to_the_open_one():
    raw = make_docx(
        paragraph("4.4. Студент подает документы:")
        + paragraph("4.4.1 для отпуска – листок нетрудоспособности.")
        + paragraph("Если листок не прошел проверку, приказ отменяется.")
        + paragraph("4.4.2 для ухода за ребенком – копия свидетельства.")
        + paragraph("4.4.2.1 смерть другого родителя.")
    )
    markdown = convert_docx_bytes(raw).markdown
    assert "нетрудоспособности.\n\nЕсли листок не прошел проверку, приказ отменяется.\n:::" in markdown
    assert [f"#p_4_4_{n} " in markdown for n in ("1", "2", "2_1")] == [True] * 3


@pytest.mark.parametrize("following,belongs", [("4.4.2 копия.", True), ("4.5. Другой пункт.", False)])
def test_captioned_table_does_not_decide_where_the_text_before_it_belongs(following, belongs):
    raw = make_docx(
        paragraph("4.4. Студент подает документы:")
        + paragraph("4.4.1 заявление.")
        + paragraph("Его подписывает студент.")
        + paragraph("Таблица 1")
        + table(paragraph("Срок"), paragraph("Май"))
        + paragraph(following)
    )
    markdown = convert_docx_bytes(raw).markdown
    assert ("заявление.\n\nЕго подписывает студент.\n:::" in markdown) == belongs
    assert markdown.count("Его подписывает студент.") == markdown.count("{.legal-table #table_1 ") == 1
    assert markdown.index("подписывает") < markdown.index("legal-table") < markdown.index(following[-6:])


def test_glossary_heading_keeps_the_link_to_its_number():
    raw = make_docx(paragraph("1. Термины и определения", properties=CENTER) + paragraph("ОП – программа."))
    assert "[]{#sec_1} {#sec_glossary}" in convert_docx_bytes(raw).markdown


@pytest.mark.parametrize("text", ["4.4.2026 начинается прием заявлений.", "4.4.3 или более поздняя версия."])
def test_date_or_version_after_a_subclause_is_not_a_clause(text):
    raw = make_docx(
        paragraph("4.4. Перечень:")
        + paragraph("4.4.1 заявление.")
        + paragraph("Требования приведены ниже.")
        + paragraph(text)
    )
    assert text in convert_docx_bytes(raw).markdown


def run(content: str, properties: str = "") -> str:
    return f"<w:r><w:rPr>{properties}</w:rPr>{content}</w:r>"


def text_of(raw: bytes) -> str:
    return " ".join(html_to_text(_render_pandoc_html(convert_docx_bytes(raw).markdown)).split())


@pytest.mark.parametrize("in_table", [False, True])
def test_field_that_a_user_called_contents_stays(in_table):
    field = (
        '<w:sdt><w:sdtPr><w:alias w:val="Содержание"/><w:richText/></w:sdtPr>'
        f"<w:sdtContent>{paragraph('Проверить оригиналы заявлений.')}</w:sdtContent></w:sdt>"
    )
    raw = make_docx(paragraph("1. План работы.") + (table(field) if in_table else field))
    assert "Проверить оригиналы заявлений." in text_of(raw)


@pytest.mark.parametrize(
    "content,name",
    [
        (run('<w:sym w:font="Symbol" w:char="F0B3"/>'), "sym"),
        (run("<w:t>\uf0b3</w:t>"), "symbol font"),
        (run('<w:endnoteReference w:id="1"/>'), "endnoteReference"),
        (run("<w:ruby/>"), "ruby"),
        (run('<w:fldChar w:fldCharType="begin"/><w:instrText>EQ</w:instrText>'), "field"),
    ],
)
@pytest.mark.parametrize("place", ["paragraph", "cell", "stamp", "footnote"])
def test_content_that_the_converter_cannot_read_stops_the_conversion(content, name, place):
    text = paragraph("Нужен средний балл 8.", extra=content)
    note = f'<w:footnote w:id="1">{text}</w:footnote>'
    body = {
        "paragraph": text,
        "cell": table(text),
        "stamp": paragraph("Москва 2025", extra=content),
        "footnote": paragraph("Пункт.", extra=run('<w:footnoteReference w:id="1"/>')),
    }[place]
    raw = make_docx(body, footnotes_xml=note if place == "footnote" else None)
    with pytest.raises(ValueError, match=name):
        convert_docx_bytes(raw)


def test_formula_outside_a_paragraph_stops_the_conversion():
    with pytest.raises(ValueError, match="oMathPara"):
        convert_docx_bytes(make_docx(paragraph("Пункт.") + f"<m:oMathPara>{FORMULA}</m:oMathPara>"))


@pytest.mark.parametrize("wrapped", [False, True])
def test_table_row_removed_by_a_tracked_change_goes(wrapped):
    def row(text: str, properties: str = "") -> str:
        return f"<w:tr><w:trPr>{properties}</w:trPr><w:tc>{paragraph(text)}</w:tc></w:tr>"

    removed = row("1 мая", '<w:del w:id="1"/>')
    if wrapped:
        removed = f"<w:sdt><w:sdtContent>{removed}</w:sdtContent></w:sdt>"
    raw = make_docx(f"<w:tbl>{row('Срок')}{removed}{row('1 июня', '<w:ins w:id="2"/>')}</w:tbl>")
    assert text_of(raw) == "Срок 1 июня"


@pytest.mark.parametrize("change", ["cellDel", "cellMerge"])
def test_tracked_change_of_cells_stops_the_conversion(change):
    cell = f"<w:tc><w:tcPr><w:{change}/></w:tcPr>{paragraph('1 мая')}</w:tc>"
    with pytest.raises(ValueError, match="tracked change"):
        convert_docx_bytes(make_docx(f"<w:tbl><w:tr>{cell}</w:tr></w:tbl>"))


@pytest.mark.parametrize("tag", ["del", "moveFrom"])
def test_removed_numbered_paragraph_does_not_take_a_number(tag):
    mark = f"{NUMBERED}<w:rPr><w:{tag}/></w:rPr>"
    removed = f"<w:p><w:pPr>{mark}</w:pPr><w:{tag}>{run('<w:t>Второй.</w:t>')}</w:{tag}></w:p>"
    raw = make_docx(
        paragraph("Первый.", properties=NUMBERED) + removed + paragraph("Третий.", properties=NUMBERED),
        numbering_xml=APPENDIX_NUMBERING,
    )
    assert text_of(raw) == "Приложение 1 Первый. Приложение 2 Третий."


def test_tracked_change_that_joins_paragraphs_stops_the_conversion():
    raw = make_docx(paragraph("Начало", properties="<w:rPr><w:del/></w:rPr>") + paragraph("и конец."))
    with pytest.raises(ValueError, match="joins two paragraphs"):
        convert_docx_bytes(raw)


@pytest.mark.parametrize("in_table", [False, True])
@pytest.mark.parametrize("tag", ["br", "cr"])
def test_every_kind_of_line_break_separates_words(tag, in_table):
    lines = f"<w:p>{run(f'<w:t>В состав входят:</w:t><w:{tag}/><w:t>председатель</w:t>')}</w:p>"
    raw = make_docx(table(lines) if in_table else lines)
    assert text_of(raw) == "В состав входят: председатель"
    assert "<br />" in _render_pandoc_html(convert_docx_bytes(raw).markdown)


@pytest.mark.parametrize("in_table", [False, True])
def test_space_at_the_edge_of_a_mark_or_a_link_stays(in_table):
    mark = run('<w:t xml:space="preserve">2 </w:t>', '<w:vertAlign w:val="superscript"/>')
    link = f'<w:hyperlink r:id="rId1">{run('<w:t xml:space="preserve">порядок </w:t>')}</w:hyperlink>'
    line = f"<w:p>{mark}{run('<w:t xml:space="preserve">Всероссийским считается </w:t>')}{link}{run('<w:t>НИУ ВШЭ.</w:t>')}</w:p>"
    raw = make_docx(
        table(line, paragraph("")) if in_table else line,
        rels_xml='<Relationship Id="rId1" Target="https://www.hse.ru/" TargetMode="External"/>',
    )
    assert text_of(raw) == "2 Всероссийским считается порядок НИУ ВШЭ."


BEGIN, SEPARATE, END = (run(f'<w:fldChar w:fldCharType="{kind}"/>') for kind in ("begin", "separate", "end"))


def code(text: str) -> str:
    return run(f"<w:instrText>{text}</w:instrText>")


@pytest.mark.parametrize("in_table", [False, True])
@pytest.mark.parametrize("name", ["ТекстБезОглавления", "TocText", "Содержание"])
def test_paragraph_with_a_style_named_like_a_table_of_contents_stays(name, in_table):
    text = paragraph("2. Заявления принимаются до 20 июня.", properties=f'<w:pStyle w:val="{name}"/>')
    raw = make_docx(paragraph("1. Пункт.") + (table(text) if in_table else text))
    assert "Заявления принимаются до 20 июня." in text_of(raw)


def test_table_of_contents_filled_in_by_a_field_goes():
    page = BEGIN + code("PAGEREF _Toc1") + SEPARATE + run("<w:t>3</w:t>") + END
    raw = make_docx(
        f"<w:p>{BEGIN}{code('TOC \\o')}{SEPARATE}{run('<w:t>1. Сроки </w:t>')}{page}</w:p>"
        f"<w:p>{run('<w:t>2. Оценки 4</w:t>')}</w:p>"
        # Word may leave the end of the field in the first paragraph of the text.
        f"<w:p>{END}{run('<w:t>1. Студент подает заявление.</w:t>')}</w:p>"
    )
    conv = convert_docx_bytes(raw)
    assert text_of(raw).endswith("Студент подает заявление.")
    assert "Сроки" not in conv.markdown and "Оценки" not in conv.markdown
    assert "#p_1 " in conv.markdown


@pytest.mark.parametrize("same_line", [False, True])
def test_text_typed_inside_the_block_of_contents_stays(same_line):
    typed = run("<w:t>Заявления принимаются до 20 июня.</w:t>")
    raw = make_docx(
        '<w:sdt><w:sdtPr><w:docPartObj><w:docPartGallery w:val="Table of Contents"/></w:docPartObj></w:sdtPr>'
        f"<w:sdtContent>{paragraph('Оглавление')}"
        f"<w:p>{BEGIN}{code('TOC')}{SEPARATE}{run('<w:t>1. Сроки 3</w:t>')}</w:p>"
        f"<w:p>{run('<w:t>2. Оценки 4</w:t>')}{END}{typed if same_line else ''}</w:p>"
        f"{'' if same_line else f'<w:p>{typed}</w:p>'}</w:sdtContent></w:sdt>" + paragraph("1. Первый пункт.")
    )
    markdown = convert_docx_bytes(raw).markdown
    assert "Заявления принимаются до 20 июня." in markdown and "#p_1 " in markdown
    assert not any(word in markdown for word in ("Оглавление", "Сроки", "Оценки"))


@pytest.mark.parametrize(
    "field",
    [
        '<w:fldSimple w:instr="SYMBOL 8805"/>',
        BEGIN + code("SYMBOL 8805") + SEPARATE + END,
        # A space is not a result.
        f'<w:fldSimple w:instr="SYMBOL 8805">{run("<w:t> </w:t>")}</w:fldSimple>',
        BEGIN + code("SYMBOL 8805") + SEPARATE + run("<w:t> </w:t><w:tab/><w:br/>") + END,
        # The result of another field does not count.
        BEGIN
        + code("SYMBOL 8805")
        + SEPARATE
        + END
        + BEGIN
        + code("REF a")
        + SEPARATE
        + run("<w:t>8</w:t>")
        + END,
        BEGIN + code("IF") + run("<w:t>8</w:t>") + SEPARATE + run("<w:t>9</w:t>") + END,
        BEGIN + code("REF a") + SEPARATE + run("<w:t>8</w:t>"),
        END,
    ],
)
def test_field_without_a_reliable_result_stops_the_conversion(field):
    with pytest.raises(ValueError, match="field"):
        convert_docx_bytes(make_docx(paragraph("Средний балл", extra=field)))


def test_stored_results_of_nested_fields_stay():
    inner = BEGIN + code("REF b") + SEPARATE + run("<w:t>8</w:t>") + END
    raw = make_docx(paragraph("Балл ", extra=BEGIN + code("REF a") + SEPARATE + inner + END))
    assert text_of(raw) == "Балл 8"


SCRIPT_STYLES = (
    '<w:style w:type="character" w:styleId="up"><w:name w:val="up"/>'
    '<w:rPr><w:vertAlign w:val="superscript"/></w:rPr></w:style>'
    '<w:style w:type="character" w:styleId="hidden"><w:name w:val="h"/><w:rPr><w:vanish/></w:rPr></w:style>'
    '<w:style w:type="character" w:styleId="child"><w:name w:val="c"/><w:basedOn w:val="hidden"/></w:style>'
)


@pytest.mark.parametrize("place", ["paragraph", "cell", "heading", "footnote"])
@pytest.mark.parametrize(
    "properties, tag",
    [
        ('<w:vertAlign w:val="superscript"/>', "sup"),
        ('<w:vertAlign w:val="subscript"/>', "sub"),
        ('<w:rStyle w:val="up"/>', "sup"),
        ('<w:b/><w:vertAlign w:val="superscript"/>', "sup"),
    ],
)
def test_raised_and_lowered_text_keeps_its_place(properties, tag, place):
    # Word splits the exponent into runs at will.
    script = run("<w:t>−</w:t>", properties) + run("<w:t>3</w:t>", properties)
    text = paragraph("Доля 10", extra=script + run('<w:t xml:space="preserve"> от объема</w:t>'))
    body = {
        "paragraph": text,
        "cell": table(text, paragraph("")),
        "heading": text.replace("<w:pPr>", f"<w:pPr>{CENTER}"),
        "footnote": paragraph("Пункт.", extra=run('<w:footnoteReference w:id="1"/>')),
    }[place]
    raw = make_docx(body, styles_xml=SCRIPT_STYLES, footnotes_xml=f'<w:footnote w:id="1">{text}</w:footnote>')
    conv = convert_docx_bytes(raw)
    html = _render_pandoc_html(conv.markdown)
    assert f"10<{tag}>−3</{tag}> от объема" in re.sub(r"</?(strong|em)>", "", html)
    assert losses(raw, conv.markdown, conv.approval_lines) == []
    # The check notices when the exponent is glued to the number.
    glued = conv.markdown.replace(f"<{tag}>", "").replace(f"</{tag}>", "").replace("−", "")
    assert losses(raw, glued, conv.approval_lines) != []


RAISED = '<w:vertAlign w:val="superscript"/>'


@pytest.mark.parametrize("in_table", [False, True])
@pytest.mark.parametrize("sign, digit", [("", "<w:i/>"), ("<w:b/>", "<w:i/>"), ("<w:i/>", "")])
def test_exponent_with_mixed_formatting_stays_whole(sign, digit, in_table):
    script = run("<w:t>−</w:t>", sign + RAISED) + run("<w:t>3</w:t>", digit + RAISED)
    text = paragraph("Доля 10", extra=script + run("<w:t>, не более</w:t>"))
    html = _render_pandoc_html(convert_docx_bytes(make_docx(table(text) if in_table else text)).markdown)
    assert "10<sup>−3</sup>, не более" in re.sub(r"</?(strong|em)>", "", html)


def test_lone_raised_sign_stays_raised_and_punctuation_does_not():
    raw = make_docx(
        paragraph(
            "Ион Na",
            extra=run("<w:t>+</w:t>", RAISED) + run("<w:t> и 5</w:t>") + run("<w:t>, </w:t>", RAISED),
        )
    )
    html = _render_pandoc_html(convert_docx_bytes(raw).markdown)
    assert "Na<sup>+</sup> и 5," in html


def test_special_characters_in_a_partly_italic_word_stay():
    raw = make_docx(paragraph("а", extra=run("<w:t>n*2*k_1</w:t>", "<w:i/>") + run("<w:t>б</w:t>")))
    assert text_of(raw) == "аn*2*k_1б"


def test_small_print_that_is_raised_as_a_whole_is_ordinary_text():
    raised = '<w:vertAlign w:val="superscript"/>'
    raw = make_docx(f"<w:p>{run('<w:t>(фамилия, </w:t>', raised)}{run('<w:t>имя)</w:t>', raised)}</w:p>")
    assert "<sup>" not in convert_docx_bytes(raw).markdown


@pytest.mark.parametrize(
    "properties", ["<w:vanish/>", "<w:strike/>", "<w:dstrike/>", '<w:rStyle w:val="child"/>']
)
def test_hidden_or_struck_out_text_stops_the_conversion(properties):
    text = paragraph("Студентам", extra=run("<w:t> не </w:t>", properties) + run("<w:t>разрешается</w:t>"))
    with pytest.raises(ValueError, match="hidden or struck out"):
        convert_docx_bytes(make_docx(text, styles_xml=SCRIPT_STYLES))


@pytest.mark.parametrize(
    "properties", ['<w:vanish w:val="0"/>', '<w:rStyle w:val="child"/><w:vanish w:val="0"/>']
)
def test_text_with_hiding_switched_off_stays(properties):
    raw = make_docx(paragraph("Студентам", extra=run("<w:t> не</w:t>", properties)), styles_xml=SCRIPT_STYLES)
    assert text_of(raw) == "Студентам не"


def test_hidden_paragraph_mark_and_struck_out_full_stop_do_not_stop_the_conversion():
    raw = make_docx(
        paragraph("Пункт", properties="<w:rPr><w:vanish/></w:rPr>", extra=run("<w:t>.</w:t>", "<w:strike/>"))
    )
    assert text_of(raw) == "Пункт."


@pytest.mark.parametrize("hidden", [["."], [","], [",", " "]])
def test_hidden_separator_inside_a_number_stops_the_conversion(hidden):
    marks = "".join(run(f'<w:t xml:space="preserve">{mark}</w:t>', "<w:vanish/>") for mark in hidden)
    with pytest.raises(ValueError, match="inside a number"):
        convert_docx_bytes(make_docx(paragraph("Размер скидки 2", extra=marks + run("<w:t>5 %</w:t>"))))


@pytest.mark.parametrize("in_table", [False, True])
def test_stamp_with_both_lines_styled_as_headings_goes(in_table):
    styles = '<w:style w:type="paragraph" w:styleId="H1"><w:name w:val="heading 1"/></w:style>'
    heading = '<w:pStyle w:val="H1"/>'
    stamp = paragraph("Приложение 1", properties=heading) + paragraph(
        "к Положению об аттестации студентов НИУ ВШЭ", properties=heading
    )
    raw = make_docx(
        paragraph("1. Первый пункт.") + (table(stamp) if in_table else stamp) + paragraph("2. Второй пункт."),
        styles_xml=styles,
    )
    conv = convert_docx_bytes(raw, document_title=PARENT, parent_titles=(PARENT,))
    assert "к Положению" not in conv.markdown and "Приложение 1" in conv.markdown
    assert losses(raw, conv.markdown, conv.approval_lines) == []


@pytest.mark.parametrize(
    "line", ["к Положениям об аттестации студентов НИУ ВШЭ", "к Положенному об аттестации студентов НИУ ВШЭ"]
)
def test_reference_to_several_regulations_is_not_a_stamp(line):
    raw = make_docx(paragraph("Приложение 5") + paragraph(line) + paragraph("1. Первый пункт."))
    conv = convert_docx_bytes(raw, document_title=PARENT, parent_titles=(PARENT,))
    assert line in conv.markdown


@pytest.mark.parametrize("in_table", [False, True])
@pytest.mark.parametrize(
    "exponent, expected",
    [("2", "10^2 "), ("−3", "10^(−3) "), ("n*2", "10^(n*2) "), ("i<n", "10^(i<n) "), ("a>b", "10^(a>b) ")],
)
def test_both_searches_keep_an_exponent_apart_from_the_number(tmp_path, exponent, expected, in_table):
    escaped = exponent.replace("<", "&lt;").replace(">", "&gt;")
    note = "" if in_table else run('<w:footnoteReference w:id="1"/>')
    text = paragraph(
        "1. Размер 10",
        extra=run(f"<w:t>{escaped}</w:t>", RAISED) + run('<w:t xml:space="preserve"> баллов</w:t>') + note,
    )
    raw = make_docx(
        paragraph("Раздел 1. Сроки", properties=CENTER) + (table(text) if in_table else text),
        footnotes_xml=f'<w:footnote w:id="1">{paragraph("Сноска.")}</w:footnote>',
    )
    conv = convert_docx_bytes(raw)
    html = _render_pandoc_html(conv.markdown)
    assert losses(raw, conv.markdown, conv.approval_lines) == []

    entries = legal_search_entries("doc", "Документ", "Документ", [], html)
    found = [entry["text"] for entry in entries if expected in entry["text"]]
    assert found and all("баллов1" not in text for text in found)

    path = tmp_path / "doc.md"
    markdown = conv.markdown + "\n\nТекст раздела для поиска." * 20
    path.write_text(f"---\ntitle: Документ\n---\n\n{markdown}\n", encoding="utf-8")
    _, blocks = parse_legal_document(path, {"slug": "doc", "short_title": "Документ"}, 1)
    assert any(expected in block.statement_tex for block in blocks)


BY_HAND = '<w:position w:val="10"/><w:sz w:val="16"/>'


@pytest.mark.parametrize("in_table", [False, True])
@pytest.mark.parametrize("exponent", ["2", "−3"])
def test_exponent_raised_by_hand_stops_the_conversion(exponent, in_table):
    text = paragraph("Доля 10", extra=run(f"<w:t>{exponent}</w:t>", BY_HAND))
    with pytest.raises(ValueError, match="raised or lowered by hand"):
        convert_docx_bytes(make_docx(table(text) if in_table else text))


@pytest.mark.parametrize(
    "body",
    [
        paragraph("Доля 10", extra=run("<w:t>2</w:t>", BY_HAND + RAISED)),
        paragraph("Доля 10", extra=run("<w:t>, </w:t>", BY_HAND) + run("<w:t>2</w:t>")),
        f"<w:p>{run('<w:t>Доля 10</w:t>', BY_HAND)}{run('<w:t>, 2</w:t>', BY_HAND)}</w:p>",
        paragraph("Доля 10, 2", extra=run("<w:t>!</w:t>", '<w:position w:val="0"/>')),
    ],
)
def test_harmless_shift_of_text_does_not_stop_the_conversion(body):
    assert re.fullmatch(r"Доля 10,? ?2!?", re.sub(r"\s+", " ", text_of(make_docx(body))))


def dash_bullets(glyph: str) -> str:
    return (
        '<w:abstractNum w:abstractNumId="0"><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="bullet"/>'
        f'<w:lvlText w:val="{glyph}"/></w:lvl></w:abstractNum>'
        '<w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num>'
    )


SECTION = paragraph("Раздел 1. Возврат", properties=CENTER)
BULLET = '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr>'


@pytest.mark.parametrize("place", ["body", "clause", "table", "footnote"])
@pytest.mark.parametrize("by_word", [False, True])
@pytest.mark.parametrize(
    "lines",
    [
        ["В = Сопл", "0,5 × Сгод,", "где Сгод – стоимость года обучения."],
        ["В = Сопл", "Сгод × 0,5", "Скидка"],
        ["С.п.о. = П.с.о", "c.г.о.n х (норм.срок – n)"],
        ["С.п.о. = П.с.о.", "c.г.о. n х 2,", "Сгод - Сдолг"],
        ["В = Сопл", "Стоимость обучения х 0,5", "(Сгод - Сдолг) × 2"],
        ["Температура:", "10 °C", "20 °C"],
        ["В = Сопл", "Сгод, где Сгод – стоимость года обучения."],
        ["В = Сопл", "Сгод (стоимость года обучения)"],
        ["С.п.о. = П.с.о.", "с.г.о. n,", "долг, где долг – остаток по договору"],
        ["Просрочка:", "2 балла", "2,5 балла", "2 балла за каждый день"],
        ["В ≥ Сопл", "Сгод × 0,5"],
    ],
)
def test_minus_at_the_start_of_a_line_stays(lines, by_word, place):
    def line(text: str) -> str:
        if text not in lines[1:] or text.startswith("где"):
            return paragraph(text)
        return paragraph(text, properties=BULLET) if by_word else paragraph(f"- {text}")

    text = "".join(map(line, lines))
    body = {"clause": paragraph("1. Размер возврата.") + text, "table": SECTION + table(text)}.get(
        place, text
    )
    notes = None
    if place == "footnote":
        body = paragraph("Текст", extra=run('<w:footnoteReference w:id="1"/>'))
        notes = f'<w:footnote w:id="1">{text}</w:footnote>'
    raw = make_docx(body, numbering_xml=dash_bullets("\uf02d"), footnotes_xml=notes)
    html = _render_pandoc_html(convert_docx_bytes(raw).markdown)
    printed = re.sub(r"\s+", " ", html_to_text(html))
    entries = legal_search_entries("doc", "Документ", "Документ", [], html)
    for text in lines[1:]:
        if not text.startswith("где"):
            assert re.search(rf"[-–] {re.escape(text)}", printed)
            if place in ("clause", "table"):
                assert any(re.search(rf"[-–] {re.escape(text)}", entry["text"]) for entry in entries)


@pytest.mark.parametrize("by_word", [False, True])
@pytest.mark.parametrize(
    "lines",
    [
        ["В = Сопл", "+ Сдоп"],
        ["В = Сопл +", "Сдоп"],
        ["В = Сопл", "× 0,5", "+ Сдоп"],
        ["В", "= Сопл", "+ Сдоп"],
        ["В ≥ Сопл", "+ Сдоп"],
        ["В = Сгод", "х (норм.срок – n)"],
        ["В = Сгод х", "(норм.срок – n)"],
        ["В = Сгод", "x Кпер"],
    ],
)
def test_minus_after_any_line_of_a_formula_stays(lines, by_word):
    minus = paragraph("Сгод × 0,5", properties=BULLET) if by_word else paragraph("– Сгод × 0,5")
    raw = make_docx(SECTION + "".join(map(paragraph, lines)) + minus, numbering_xml=dash_bullets("\uf02d"))
    html = _render_pandoc_html(convert_docx_bytes(raw).markdown)
    formula = " ".join([*lines, "– Сгод × 0,5"])
    assert formula in " ".join(html_to_text(html).split())
    entries = legal_search_entries("doc", "Документ", "Документ", [], html)
    assert any(formula in " ".join(entry["text"].split()) for entry in entries)


@pytest.mark.parametrize("in_table", [False, True])
@pytest.mark.parametrize(
    "lines",
    [
        ["Разряды:", "1-4 разряд", "1–3 юношеский разряд"],
        ["Доля = С / П, где", "С – стоимость", "П – период"],
        ["В = С;", "студенты", "аспиранты"],
        ["Расчёт: 2 × 3 = 6,", "стоимость периода обучения", "стоимость кредита"],
        ["С.п.о. = П.с.о.", "стоимость периода обучения", "полная стоимость по договору"],
        ["Скидка = 0,5 х Сгод.", "студенты", "экстерны"],
        [
            "Всего: 186 * 9 = 1674,",
            "остаток, для него вычитается год: 1674 – 540*2 = 594",
            "итог года: 5 х 2",
        ],
    ],
)
def test_items_of_a_list_with_dashes_stay_a_list(lines, in_table):
    text = paragraph(lines[0]) + "".join(paragraph(f"– {line}") for line in lines[1:])
    raw = make_docx(paragraph("1. Первый пункт.") + (table(text) if in_table else text))
    assert _render_pandoc_html(convert_docx_bytes(raw).markdown).count("<li>") == 2


@pytest.mark.parametrize("in_table", [False, True])
@pytest.mark.parametrize("by_word", [False, True])
def test_minus_before_office_math_that_continues_a_formula_stays(by_word, in_table):
    def math(text: str) -> str:
        return f"<m:oMath><m:r><m:t>{text}</m:t></m:r></m:oMath>"

    term = paragraph("", properties=BULLET, extra=math("D"))
    if not by_word:
        term = paragraph("– ", extra=math("D"))
    text = paragraph("", extra=math("B=C")) + term
    raw = make_docx(SECTION + (table(text) if in_table else text), numbering_xml=dash_bullets("\uf02d"))
    html = _render_pandoc_html(convert_docx_bytes(raw).markdown)
    assert "<li>" not in html
    assert re.search(r"[-–]\s*D", html_to_text(html))


def test_minus_after_a_line_break_in_a_list_item_stays():
    extra = run('<w:br/><w:t xml:space="preserve">- 0,5 × Сгод</w:t>')
    raw = make_docx(paragraph("- возврат В = Сопл", extra=extra) + paragraph("- прочее"))
    html = _render_pandoc_html(convert_docx_bytes(raw).markdown)
    assert "- 0,5 × Сгод" in html_to_text(html)


def test_label_of_an_appendix_file_with_both_lines_styled_as_headings_goes():
    styles = '<w:style w:type="paragraph" w:styleId="H1"><w:name w:val="heading 1"/></w:style>'
    heading = '<w:pStyle w:val="H1"/>'
    raw = make_docx(
        paragraph("Приложение 1", properties=heading)
        + paragraph("к Положению об аттестации студентов НИУ ВШЭ", properties=heading)
        + paragraph("Порядок пересдач", properties=CENTER)
        + paragraph("1. Первый пункт."),
        styles_xml=styles,
    )
    conv = convert_docx_bytes(
        raw, appendix_number=1, skip_title="Приложение 1. Порядок пересдач", parent_titles=(PARENT,)
    )
    assert "Приложение 1" not in conv.markdown and "к Положению" not in conv.markdown
    assert "Первый пункт" in conv.markdown
    # Links to both headings keep working.
    assert all(f"app_1_sec_{number}" in conv.markdown + conv.merged_title_suffix for number in (1, 2))
    assert losses(raw, conv.markdown, [*conv.approval_lines, "Порядок пересдач"]) == []


def test_typed_mark_that_opens_a_note_is_not_an_exponent_in_search():
    html = '<section id="sec_1"><h2>Раздел</h2><p>[9] <sup>2</sup> Всероссийским считается, с.г.о. <sub>n</sub> и [0;1]<sup>2</sup></p></section>'
    entries = legal_search_entries("doc", "Документ", "Документ", [], html)
    assert any("[9] 2 Всероссийским считается, с.г.о. _n и [0;1]^2" in entry["text"] for entry in entries)


@pytest.mark.parametrize("by_word", [False, True])
@pytest.mark.parametrize("points", ["2", "2 балла", "2,5 балла", "2 балла за каждый день"])
def test_minus_in_a_table_with_one_line_per_cell_stays(points, by_word):
    minus = paragraph(points, properties=BULLET) if by_word else paragraph(f"– {points}")
    rows = [
        ("Основание", paragraph("Баллы")),
        ("Просрочка", minus),
        ("Дополнительное задание", paragraph("+ 1 балл")),
    ]
    cells = "".join(
        f"<w:tr><w:tc>{paragraph(name)}</w:tc><w:tc>{value}</w:tc></w:tr>" for name, value in rows
    )
    raw = make_docx(SECTION + f"<w:tbl>{cells}</w:tbl>", numbering_xml=dash_bullets("\uf02d"))
    html = _render_pandoc_html(convert_docx_bytes(raw).markdown)
    assert f"Просрочка – {points} Дополнительное задание + 1 балл" in " ".join(html_to_text(html).split())
    assert any(
        f"– {points}" in entry["text"]
        for entry in legal_search_entries("doc", "Документ", "Документ", [], html)
    )


@pytest.mark.parametrize("in_table", [False, True])
@pytest.mark.parametrize("last", ["студентов НИУ ВШЭ", "студентов и слушателей"])
def test_stamp_with_the_title_split_into_headings_goes_only_whole(in_table, last):
    styles = '<w:style w:type="paragraph" w:styleId="H1"><w:name w:val="heading 1"/></w:style>'
    stamp = "".join(
        paragraph(line, properties='<w:pStyle w:val="H1"/>')
        for line in ("Приложение 1", "к Положению об аттестации", last)
    )
    raw = make_docx(
        paragraph("1. Первый пункт.") + (table(stamp) if in_table else stamp) + paragraph("2. Второй пункт."),
        styles_xml=styles,
    )
    conv = convert_docx_bytes(raw, document_title=PARENT, parent_titles=(PARENT,))
    whole = last.endswith("ВШЭ")
    assert ("к Положению" not in conv.markdown) == (last not in conv.markdown) == whole
    assert ("#app_1_p_2" in conv.markdown) or not whole
    assert losses(raw, conv.markdown, conv.approval_lines) == []


@pytest.mark.parametrize("heading_line", [0, 1, 2])
def test_approval_with_a_line_styled_as_a_heading_goes(heading_line):
    styles = '<w:style w:type="paragraph" w:styleId="H1"><w:name w:val="heading 1"/></w:style>'
    lines = ["Приложение 2", "к приказу НИУ ВШЭ от 12.02.2025 № 6.18-01/120225-3", *APPROVED.split(" ", 1)]
    stamp = "".join(
        paragraph(line, properties='<w:pStyle w:val="H1"/>' if index == heading_line else "")
        for index, line in enumerate(lines)
    )
    raw = make_docx(stamp + paragraph("1. Первый пункт."), styles_xml=styles)
    conv = convert_docx_bytes(raw)
    assert "#p_1 " in conv.markdown and "Приложение" not in conv.markdown
    assert conv.approval_lines == lines
    # A link to the former heading keeps working.
    page = HsePageInfo("https://www.hse.ru/docs/1.html", PARENT, "https://www.hse.ru/file.docx")
    entry = {"slug": "doc", "short_title": "Документ", "group": "study"}
    html = _render_pandoc_html(build_legal_markdown(entry, page, conv, []))
    assert html.count('id="sec_1"') == 1


@pytest.mark.parametrize(("num_fmt", "text"), [("none", "%1"), ("decimal", "")])
def test_label_in_a_list_style_without_a_visible_number_goes(num_fmt, text):
    numbering = dash_bullets(text).replace('"bullet"', f'"{num_fmt}"')
    raw = make_docx(
        paragraph("1. Первый пункт.")
        + paragraph("Приложение 1", properties=BULLET)
        + paragraph("к Положению об аттестации студентов НИУ ВШЭ", properties=BULLET)
        + paragraph("2. Второй пункт."),
        numbering_xml=numbering,
    )
    conv = convert_docx_bytes(raw, document_title=PARENT, parent_titles=(PARENT,))
    assert "к Положению" not in conv.markdown and "#app_1_p_2" in conv.markdown


@pytest.mark.parametrize("in_table", [False, True])
def test_omitted_label_still_counts_in_its_list(in_table):
    def level(ilvl: int, text: str) -> str:
        return (
            f'<w:lvl w:ilvl="{ilvl}"><w:start w:val="1"/><w:numFmt w:val="decimal"/>'
            f'<w:lvlText w:val="{text}"/></w:lvl>'
        )

    def item(ilvl: int, text: str) -> str:
        return paragraph(text, properties=f'<w:numPr><w:ilvl w:val="{ilvl}"/><w:numId w:val="1"/></w:numPr>')

    def appendix(number: int) -> str:
        stamp = item(0, f"Приложение {number}") + paragraph("к Положению об аттестации студентов НИУ ВШЭ")
        return (table(stamp) if in_table else stamp) + item(1, "Пункт приложения.")

    numbering = (
        '<w:abstractNum w:abstractNumId="0">'
        + level(0, "")
        + level(1, "%1.%2.")
        + '</w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num>'
    )
    raw = make_docx(paragraph("Вводный текст.") + appendix(1) + appendix(2), numbering_xml=numbering)
    conv = convert_docx_bytes(raw, document_title=PARENT, parent_titles=(PARENT,))
    assert "к Положению" not in conv.markdown
    assert "#app_1_p_1_1 " in conv.markdown and "#app_2_p_2_1 " in conv.markdown
