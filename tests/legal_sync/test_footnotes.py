"""Footnote references and marks in the accepted version of a DOCX."""

import pytest

import sync_legal
from legal_sync.docx_to_md import convert_docx_bytes
from legal_sync.fidelity import verify_word_fidelity
from sync_legal import _render_pandoc_html
from tests.legal_sync.docx import make_docx, paragraph
from tests.legal_sync.test_sync_document import ENTRY, Site

NOTE = f'<w:footnote w:id="1">{paragraph("Сноска.")}</w:footnote>'
REF = '<w:footnoteReference w:id="1"/>'


def custom_mark(text: str) -> bytes:
    run = f'<w:r><w:footnoteReference w:customMarkFollows="1" w:id="1"/><w:t>{text}</w:t></w:r>'
    return make_docx(paragraph("1. Подать заявление", extra=run), footnotes_xml=NOTE)


def test_custom_mark_shares_text_with_deadline():
    raw = custom_mark("* до 1 июня.")
    markdown = convert_docx_bytes(raw).markdown
    assert "]: Сноска." in markdown
    assert "] до 1 июня." in markdown
    assert verify_word_fidelity([raw], _render_pandoc_html(markdown)) == []


def test_fidelity_counts_source_text_even_if_conversion_lost_the_whole_mark_run():
    missing = verify_word_fidelity([custom_mark("* до 1 июня.")], "<p>1. Подать заявление</p><p>Сноска.</p>")
    assert ("июня", 1) in missing


@pytest.mark.parametrize("text", ["", "до 1 июня.", "12 дней"])
def test_ambiguous_marker_stops_conversion(text):
    with pytest.raises(ValueError, match="custom footnote mark"):
        convert_docx_bytes(custom_mark(text))


@pytest.mark.parametrize("notes", [None, NOTE.replace('id="1"', 'id="2"'), f"<w:del>{NOTE}</w:del>"])
def test_missing_definition_after_accepting_changes(notes):
    raw = make_docx(paragraph("Текст", extra=f"<w:ins><w:r>{REF}</w:r></w:ins>"), footnotes_xml=notes)
    with pytest.raises(ValueError, match="Missing definition for footnote 1"):
        convert_docx_bytes(raw)


def test_referenced_table_cannot_be_flattened():
    cell = f"<w:tc>{paragraph('Значение')}</w:tc>"
    table = f"<w:tbl><w:tr>{cell}{cell}</w:tr></w:tbl>"
    raw = make_docx(
        paragraph("Текст", extra=f"<w:r>{REF}</w:r>"),
        footnotes_xml=f'<w:footnote w:id="1">{table}</w:footnote>',
    )
    with pytest.raises(ValueError, match="table in footnote"):
        convert_docx_bytes(raw)


def test_bad_mark_leaves_previous_document_and_syncs_the_next(tmp_path, monkeypatch):
    site = Site()
    entries = [ENTRY, {**ENTRY, "slug": "next"}]
    docs = iter([custom_mark("до 1 июня."), custom_mark("* до 1 июня.")])
    previous = tmp_path / "rules.md"
    previous.write_text("Прежний текст")
    monkeypatch.setattr(sync_legal, "LEGAL_DIR", tmp_path)
    monkeypatch.setattr(sync_legal, "load_manifest", lambda: {"documents": entries})
    monkeypatch.setattr(sync_legal, "load_lock", lambda: {"documents": {}})
    monkeypatch.setattr(sync_legal, "save_lock", lambda _: None)
    monkeypatch.setattr(
        sync_legal, "fetch_bytes", lambda url: next(docs) if url.endswith(".docx") else site.fetch(url)
    )
    monkeypatch.setattr(sync_legal.sys, "argv", ["sync_legal.py", "--update"])
    assert sync_legal.main() == 1
    assert previous.read_text() == "Прежний текст"
    assert "до 1 июня." in (tmp_path / "next.md").read_text()
