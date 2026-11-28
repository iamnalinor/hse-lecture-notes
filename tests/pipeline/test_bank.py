"""Линтер и сборка банков билетов."""

from __future__ import annotations

import json
import re
from pathlib import Path

import pymupdf
import pytest

from pipeline.support import HAS_TEX, build, lint, make_colloq

BANK = r"""
about: Набор для тренировки.
ticket:
  - kind: proof
    title: Теорема с доказательством
    points: 2 балла
    count: 1
    proofs: true
  - kind: definition
    title: Вопрос на формулировку
    count: 2
questions:
  - id: assoc
    kind: proof
    topic: product
    text: Ассоциативность умножения матриц $(AB)C = A(BC)$; см. [-@thm:lec01:assoc].
    refs: [thm:lec01:assoc, rem:colloq1:order]
  - id: assoc-proof
    kind: proof
    topic: product
    text: Ассоциативность еще раз.
    refs: [thm:lec01:assoc]
  - id: matrix
    kind: definition
    topic: product
    text: Что такое матрица?
    refs: [def:lec01:matrix]
  - id: elem
    kind: definition
    topic: product
    text: Элементарное преобразование.
    answer: >-
      Свое: $\lambda \ne 0$, как в @rem:colloq1:order.
    refs: [def:lec02:elem, prob:colloq1:square]
"""


CITE = "Смотри [см. -@thm:lec01:assoc, п. 2] и @rem:colloq1:order --- это важно."


GENERATOR = """
# Генератор билетов {#sec:colloq1:generator}

```{=latex}
Генератор~--- на сайте: \\url{https://hse.nalinor.dev/algebra/colloq1}.
```
"""


def make_bank(demo: Path, text: str = BANK) -> Path:
    page = make_colloq(demo)
    # раздел генератора: на сайте в нём генератор, в PDF — ссылка на сайт
    page.write_text(page.read_text(encoding="utf-8") + f"\n{CITE}\n{GENERATOR}", encoding="utf-8")
    dst = demo / "prep" / "algebra" / "colloq1-bank.yaml"
    dst.write_text(text, encoding="utf-8")
    return dst


def test_bank_builds(demo: Path):
    """colloq1-bank.yaml → bank.json рядом с фрагментом: тексты в HTML, ссылки, документ каждого ответа."""
    make_bank(demo)
    res = lint(demo)
    assert res.returncode == 0, res.stdout
    # одна тема на все вопросы — линтер предупреждает, что темы в билете будут повторяться
    assert "темы будут повторяться" in res.stdout
    res = build(demo, "--no-pdf")
    assert res.returncode == 0, res.stderr
    site = demo / "build" / "site-data"
    bank = json.loads((site / "algebra" / "colloq1" / "bank.json").read_text(encoding="utf-8"))
    assert [t["kind"] for t in bank["ticket"]] == ["proof", "definition"]
    assert bank["ticket"][1]["points"] == ""
    assert bank["topics"] == {"product": "Умножение матриц"}
    q = {x["id"]: x for x in bank["questions"]}
    assert q["assoc"]["refs"] == [
        {"id": "thm:lec01:assoc", "doc": "01_sep03_matrices"},
        {"id": "rem:colloq1:order", "doc": "colloq1"},
    ]
    assert 'class="math inline">(AB)C = A(BC)</span>' in squash_html(q["assoc"]["text"])
    assert 'data-ref="thm:lec01:assoc"' in q["assoc"]["text"]
    assert 'href="../01_sep03_matrices/#thm:lec01:assoc"' in q["assoc"]["text"]
    assert "1.3 (лекция\u00a01)" in q["assoc"]["text"]
    assert q["assoc"]["answer"] == ""
    # своя метка страницы — якорь на этой же странице, «Замечание N» без номера лекции
    assert 'href="#rem:colloq1:order"' in q["elem"]["answer"]
    assert "Замечание\u00a01<" in q["elem"]["answer"]
    assert bank["ticket"][0]["proofs"] is True and bank["ticket"][1]["proofs"] is False
    assert bank["about"] == "Набор для тренировки."
    # временные файлы рендера банка не остаются в site-data
    assert sorted(p.name for p in (site / "algebra" / "colloq1").iterdir()) == [
        "bank.json",
        "fragment.html",
        "index.html",
        "meta.json",
    ]
    courses = json.loads((site / "courses.json").read_text(encoding="utf-8"))
    assert {p["id"]: p["bank"] for p in courses["preps"]["algebra"]} == {"kr1": False, "colloq1": True}
    # Вопросы банка не попадают в сам фрагмент страницы.
    frag = (site / "algebra" / "colloq1" / "fragment.html").read_text(encoding="utf-8")
    assert "Что такое матрица" not in frag


@pytest.mark.parametrize(
    "old,new,expected",
    [
        ("refs: [def:lec01:matrix]", "refs: [def:lec01:nope]", "метки def:lec01:nope нет"),
        ("refs: [def:lec01:matrix]", "refs: [sec:colloq1:product]", "раздел; в refs — блоки"),
        ("refs: [def:lec01:matrix]", "refs: []", "нет ответа"),
        (
            "    kind: definition\n    topic: product\n    text: Что",
            "    kind: blitz\n    topic: product\n    text: Что",
            "вид 'blitz' не объявлен",
        ),
        (
            "topic: product\n    text: Что",
            "topic: limits\n    text: Что",
            "нет раздела {#sec:colloq1:limits}",
        ),
        ("    count: 2", "    count: 3", "вопросов вида definition 2, а в билете их 3"),
        ("  - id: elem", "  - id: matrix", "id повторяется"),
        ("Что такое матрица?", '"Что такое $\\lambda$?"', "обратная косая черта в двойных кавычках"),
        (
            "Что такое матрица?",
            '"Что такое $\\varepsilon$?"',
            "обратная косая черта в строке в двойных кавычках",
        ),
        ("Что такое матрица?", "Что такое $ матрица?", "знак $ в тексте"),
        ("Что такое матрица?", "Что такое $\\boxed{A}$?", "boxed"),
        (
            "Что такое матрица?",
            "Что такое матрица, см. [-@def:lec09:x]?",
            "ссылка @def:lec09:x никуда не ведет",
        ),
        (
            "    text: Что такое матрица?",
            "    text: Что такое матрица?\n    level: 2",
            "неизвестный ключ 'level'",
        ),
        (
            "    text: Что такое матрица?",
            "    text: |-\n      Что такое матрица?\n      :::",
            "лишняя строка :::",
        ),
        ("Что такое матрица?", "Что такое # матрица?", "« #» в строке без кавычек"),
        (
            "refs: [thm:lec01:assoc]\n",
            "refs: [def:lec01:matrix]\n",
            "вопрос assoc-proof: в ответе нет доказательства",
        ),
    ],
)
def test_lint_bank_catches(demo: Path, old: str, new: str, expected: str):
    assert old in BANK
    make_bank(demo, BANK.replace(old, new, 1))
    res = lint(demo)
    assert res.returncode != 0
    assert expected in res.stdout, res.stdout
    # сломанный банк валит и сборку: на сайт он не уедет
    if (
        "двойных кавычках" not in expected
        and "никуда не ведет" not in expected
        and "$" not in expected
        and "boxed" not in expected
        and "нет доказательства" not in expected
    ):
        assert build(demo, "--no-pdf", "--no-html").returncode == 0  # PDF/индекс банк не трогает
        assert build(demo, "--no-pdf", "--only", "prep/algebra/colloq1.md").returncode != 0


def squash_html(text: str) -> str:
    """Переносы строк pandoc → пробел; неразрывные пробелы остаются."""
    return re.sub(r"[ \t\n]+", " ", text).strip()


def test_bank_cites_like_page(demo: Path):
    """Ссылка с префиксом и суффиксом в тексте банка рендерится ровно как та же фраза на странице."""
    make_bank(demo, BANK.replace("text: Что такое матрица?", f"text: {CITE}"))
    assert lint(demo).returncode == 0
    res = build(demo, "--no-pdf", "--only", "prep/algebra/colloq1.md")
    assert res.returncode == 0, res.stderr
    site = demo / "build" / "site-data" / "algebra" / "colloq1"
    frag = (site / "fragment.html").read_text(encoding="utf-8")
    page_p = squash_html(frag[frag.rindex("<p>Смотри") :].split("</p>")[0] + "</p>")
    bank = json.loads((site / "bank.json").read_text(encoding="utf-8"))
    text = squash_html(next(q["text"] for q in bank["questions"] if q["id"] == "matrix"))
    assert text == page_p
    assert "см. <a" in text and "п. 2" in text and "\u00a0— это" in text


def test_bank_only_by_bank_path(demo: Path):
    """--only prep/…/colloq1-bank.yaml собирает страницу вместе с банком."""
    make_bank(demo)
    res = build(demo, "--no-pdf", "--only", "prep/algebra/colloq1-bank.yaml")
    assert res.returncode == 0, res.stderr
    assert (demo / "build" / "site-data" / "algebra" / "colloq1" / "bank.json").exists()


def test_lint_bank_generator_section(demo: Path):
    """Банк и раздел {#sec:colloq1:generator} — только вместе: генератор встает в этот раздел."""
    bank = make_bank(demo)
    page = bank.with_name("colloq1.md")
    text = page.read_text(encoding="utf-8")
    page.write_text(text.replace(GENERATOR, ""), encoding="utf-8")
    res = lint(demo)
    assert res.returncode != 0
    assert "нет раздела {#sec:colloq1:generator}" in res.stdout, res.stdout
    page.write_text(text + "\n# Источники\n\n- ПУД.\n", encoding="utf-8")
    res = lint(demo)
    assert "— последний на странице" in res.stdout, res.stdout
    page.write_text(text, encoding="utf-8")
    bank.unlink()
    res = lint(demo)
    assert res.returncode != 0
    assert "раздел {#sec:colloq1:generator} без банка" in res.stdout, res.stdout


@pytest.mark.skipif(not HAS_TEX, reason="нужен TeX")
def test_bank_questions_stay_out_of_pdf(demo: Path):
    """Для PDF генератор представлен ссылкой, а вопросы доступны на сайте в bank.json."""
    make_bank(demo)
    res = build(demo, "--only", "prep/algebra/colloq1.md")
    assert res.returncode == 0, res.stderr
    tex = (demo / "build" / "tex" / "algebra" / "colloq1.tex").read_text(encoding="utf-8")
    assert "\\url{https://hse.nalinor.dev/algebra/colloq1}" in tex
    page = demo / "build" / "site-data" / "algebra" / "colloq1"
    bank = json.loads((page / "bank.json").read_text(encoding="utf-8"))
    bank_question = "Что такое матрица?"
    assert any(bank_question in question["text"] for question in bank["questions"])
    pdf_path = demo / "build" / "pdf" / "algebra" / "colloq1.pdf"
    with pymupdf.open(pdf_path) as pdf:
        pdf_text = " ".join(page.get_text() for page in pdf)
    assert bank_question not in " ".join(pdf_text.split())
    frag = (page / "fragment.html").read_text(encoding="utf-8")
    assert 'id="sec:colloq1:generator"' in frag and "hse.nalinor.dev" not in frag


ONE_OF = BANK.replace(
    """  - kind: definition
    title: Вопрос на формулировку
    count: 2
questions:
""",
    """  - one_of:
      - - kind: definition
          title: Вопрос на формулировку
          count: 2
      - - kind: extra
          title: Задача
          points: 2 балла
          count: 1
questions:
  - id: hard
    kind: extra
    topic: product
    text: Трудная задача.
    answer: Ответ.
""",
)


def test_bank_one_of(demo: Path):
    """Пункт с вариантами (`one_of`): линтер проверяет оба варианта, в bank.json — те же варианты."""
    make_bank(demo, ONE_OF)
    res = lint(demo)
    assert res.returncode == 0, res.stdout
    res = build(demo, "--no-pdf", "--only", "prep/algebra/colloq1.md")
    assert res.returncode == 0, res.stderr
    bank = json.loads(
        (demo / "build" / "site-data" / "algebra" / "colloq1" / "bank.json").read_text(encoding="utf-8")
    )
    choice = bank["ticket"][1]
    assert [[p["kind"] for p in option] for option in choice["one_of"]] == [["definition"], ["extra"]]
    assert choice["one_of"][1][0]["points"] == "2 балла"


@pytest.mark.parametrize(
    "old,new,expected",
    [
        ("      - - kind: extra", "      - - kind: definition", "вид definition уже есть в билете"),
        (
            "      - - kind: extra\n          title: Задача\n          points: 2 балла\n          count: 1\n",
            "",
            "one_of — список из двух и больше вариантов",
        ),
        (
            "    kind: extra\n    topic: product",
            "    kind: proof\n    topic: product",
            "вопросов вида extra 0, а в билете их 1",
        ),
    ],
)
def test_lint_bank_one_of_catches(demo: Path, old: str, new: str, expected: str):
    assert old in ONE_OF
    make_bank(demo, ONE_OF.replace(old, new, 1))
    res = lint(demo)
    assert res.returncode != 0
    assert expected in res.stdout, res.stdout


def test_lint_bank_without_page(demo: Path):
    (demo / "prep" / "algebra" / "colloq2-bank.yaml").write_text(BANK, encoding="utf-8")
    res = lint(demo)
    assert res.returncode != 0
    assert "банк билетов без страницы colloq2.md" in res.stdout


def test_lint_bank_by_path(demo: Path):
    """lint.py prep/…/colloq1-bank.yaml проверяет банк вместе с его страницей."""
    bank = make_bank(demo, BANK.replace("refs: [def:lec01:matrix]", "refs: [def:lec01:nope]"))
    res = lint(demo, str(bank))
    assert res.returncode != 0
    assert "метки def:lec01:nope нет" in res.stdout
