"""Status of a document on its hse.ru page."""

import pytest

from legal_sync.hse_page import parse_hse_page

LINK = '<a href="/data/xf/1/doc.docx">Скачать</a>'


def status(body: str, title: str = "Положение") -> str | None:
    page = f"<html><body><h1>{title}</h1>{body}{LINK}</body></html>"
    return parse_hse_page("https://www.hse.ru/docs/1.html", page).status


@pytest.mark.parametrize(
    "line",
    [
        'Утратило силу <a href="/abc">приказом №1</a>',
        'Документ не действует<a href="/abc"><img src="a"/></a>',
        "Утратил силу",
        "Утратило силу",
        "Правила утратили силу с 01.09.2026",
        "Документ не действует",
        "Статус: не действуют",
        'Утратило силу приказом <a href="/data/xf/2/order.docx">О признании утратившим силу</a>',
    ],
)
def test_expired(line: str) -> None:
    assert status(f"<p>{line}</p>") == "expired"
    assert status("<p>Строка меню</p>" * 60 + f"<p>{line}</p>") == "expired"


def test_expired_in_the_title_and_explicitly_active() -> None:
    assert status("", title="Положение о стипендиях (утратило силу)") == "expired"
    assert status("<dt>Статус</dt><dd>Действует</dd>") == "active"


@pytest.mark.parametrize("line", ["Документ действует до 31.12.2026", "Действует с 01.09.2025"])
def test_active_with_a_date(line: str) -> None:
    assert status(f"<p>{line}</p>") == "active"


@pytest.mark.parametrize(
    "body",
    [
        "<p>Вступил в силу: 01.09.2025</p>",
        '<p><a href="/docs/2.html">Утратило силу</a></p>',
        "<p>Утратило силу Положение о старом порядке</p>",
        '<p>Утратило силу <a href="/docs/2.html">Положение о старом порядке</a></p>',
        "<p>Действует на всех факультетах</p>",
        "<h2>Изменения</h2><p>Утратил силу</p>",
        "<h2>Связанные документы</h2><p>Не действует</p>",
    ],
)
def test_page_without_its_own_status(body: str) -> None:
    assert status(body) is None
