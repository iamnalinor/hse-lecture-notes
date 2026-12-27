import json
import re
from pathlib import Path

import pymupdf
import pytest

from notes_build import ticket_bank
from tests.support import BANK, HAS_TEX, HAS_TIKZ, build, lint, make_colloq

CITE = "Смотри [см. -@thm:lec01:assoc, п. 2] и @rem:colloq1:order --- это важно."


def make_bank(demo: Path, text: str = BANK) -> Path:
    page = make_colloq(demo)
    page.write_text(page.read_text(encoding="utf-8") + f"\n{CITE}\n", encoding="utf-8")
    dst = page.with_name("colloq1-bank.yaml")
    dst.write_text(text, encoding="utf-8")
    return dst


@pytest.mark.skipif(not HAS_TIKZ, reason="needs xelatex and dvisvgm for figures in the full catalog")
def test_bank_builds(demo: Path):
    make_bank(demo)
    res = lint(demo)
    assert res.returncode == 0, res.stdout
    # All questions share a topic, which makes repeated topics inevitable.
    assert "topics will repeat" in res.stdout
    res = build(demo, "--no-pdf")
    assert res.returncode == 0, res.stderr
    site = demo / "build" / "site-data"
    bank = json.loads((site / "algebra" / "colloq1" / "bank.json").read_text(encoding="utf-8"))
    assert [t["kind"] for t in bank["ticket"]] == ["proof", "definition"]
    assert bank["ticket"][1]["points"] == ""
    assert bank["topics"] == {"product": "1. Умножение матриц"}
    q = {x["id"]: x for x in bank["questions"]}
    assert q["assoc"]["refs"] == [
        {"id": "thm:lec01:assoc", "doc": "01_sep03_matrices"},
        {"id": "rem:colloq1:order", "doc": "colloq1"},
    ]
    assert 'class="math inline">(AB)C = A(BC)</span>' in squash_html(q["assoc"]["text"])
    assert 'data-ref="thm:lec01:assoc"' in q["assoc"]["text"]
    assert 'href="../01_sep03_matrices/#thm:lec01:assoc"' in q["assoc"]["text"]
    assert "1.3</a>" in q["assoc"]["text"]
    assert "лекция" not in q["assoc"]["text"]  # the number already starts with it
    assert q["assoc"]["answer"] == ""
    assert 'href="#rem:colloq1:order"' in q["elem"]["answer"]
    assert "Замечание\u00a02<" in q["elem"]["answer"]
    assert bank["ticket"][0]["proofs"] is True and bank["ticket"][1]["proofs"] is False
    assert bank["topic_groups"] == []
    assert sorted(p.name for p in (site / "algebra" / "colloq1").iterdir()) == [
        "bank.json",
        "fragment.html",
        "index.html",
        "meta.json",
    ]
    courses = json.loads((site / "courses.json").read_text(encoding="utf-8"))
    assert bank["topic_sections"] is True
    assert {p["id"]: p["bank"] for p in courses["preps"]["algebra"]} == {"kr1": False, "colloq1": True}
    frag = (site / "algebra" / "colloq1" / "fragment.html").read_text(encoding="utf-8")
    assert "Что такое матрица" not in frag


@pytest.mark.parametrize(
    "old,new,expected",
    [
        ("refs: [def:lec01:matrix]", "refs: [def:lec01:nope]", "label def:lec01:nope is neither"),
        ("refs: [def:lec01:matrix]", "refs: [sec:colloq1:product]", "is a section; refs take blocks"),
        ("refs: [def:lec01:matrix]", "refs: []", "questions[2].refs: [] should be non-empty"),
        (
            "    kind: definition\n    topic: product\n    text: Что",
            "    kind: blitz\n    topic: product\n    text: Что",
            "kind 'blitz' is not declared",
        ),
        (
            "topic: product\n    text: Что",
            "topic: limits\n    text: Что",
            "no section {#sec:colloq1:limits}",
        ),
        ("    count: 2", "    count: 3", "2 questions of kind definition, but the ticket needs 3"),
        ("  - id: elem", "  - id: matrix", "id is repeated"),
        (
            "Что такое матрица?",
            '"Что такое $\\varepsilon$?"',
            "backslash in a double-quoted string",
        ),
        (
            "    text: Что такое матрица?",
            "    text: Что такое матрица?\n    level: 2",
            "questions[2]: Additional properties are not allowed ('level' was unexpected)",
        ),
        (
            "    text: Что такое матрица?",
            "    text: |-\n      Что такое матрица?\n      :::",
            "stray ::: line",
        ),
        (
            "    text: Что такое матрица?",
            "    text: >-\n      Что такое матрица?\n\n      Приведи пример.",
            "several paragraphs in a >- block",
        ),
        ("Что такое матрица?", "Что такое # матрица?", "` #` in an unquoted string"),
        ("Что такое матрица?", "<!-- потом -->", "matrix: text: nothing to read"),
        ("Что такое матрица?", "Что такое матрица? <!--BANK-END-->", "matrix: text: raw html"),
        ("Что такое матрица?", "Что такое \\textbf{матрица}?", "matrix: text: raw tex"),
    ],
)
def test_broken_bank_stops_lint_and_build(demo: Path, old: str, new: str, expected: str):
    assert old in BANK
    make_bank(demo, BANK.replace(old, new, 1))
    res = lint(demo)
    assert res.returncode != 0
    assert expected in res.stdout, res.stdout
    assert build(demo, "--no-pdf", "--no-html").returncode == 0
    res = build(demo, "--no-pdf", "--only", "prep/algebra/colloq1.md")
    assert res.returncode != 0
    assert expected in res.stderr, res.stderr


@pytest.mark.parametrize(
    "old,new,expected",
    [
        ("Что такое матрица?", '"Что такое $\\lambda$?"', "backslash in double quotes"),
        ("Что такое матрица?", "Что такое $ матрица?", "$ in the text"),
        ("Что такое матрица?", "Что такое $\\boxed{A}$?", "boxed"),
        (
            "Что такое матрица?",
            "Что такое матрица, см. [-@def:lec09:x]?",
            "reference @def:lec09:x leads nowhere",
        ),
        (
            "refs: [thm:lec01:assoc]\n",
            "refs: [def:lec01:matrix]\n",
            "question assoc-proof: the answer has no proof",
        ),
    ],
)
def test_lint_catches_mistakes_in_questions(demo: Path, old: str, new: str, expected: str):
    assert old in BANK
    make_bank(demo, BANK.replace(old, new, 1))
    res = lint(demo)
    assert res.returncode != 0
    assert expected in res.stdout, res.stdout


def squash_html(text: str) -> str:
    return re.sub(r"[ \t\n]+", " ", text).strip()


def test_bank_cites_like_page(demo: Path):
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
    make_bank(demo)
    res = build(demo, "--no-pdf", "--only", "prep/algebra/colloq1-bank.yaml")
    assert res.returncode == 0, res.stderr
    assert (demo / "build" / "site-data" / "algebra" / "colloq1" / "bank.json").exists()


def test_every_text_of_the_bank_must_come_back_from_the_page():
    bank = {"questions": [{"id": "a", "text": "Да?", "answer": "Да."}]}
    page = ticket_bank.snippets_marked(bank)
    assert ticket_bank.split_rendered(page, bank) == {"a:text": "Да?", "a:answer": "Да."}
    with pytest.raises(ticket_bank.BankError, match="a:answer"):
        ticket_bank.split_rendered(page.replace("<!--BANK a:answer-->", ""), bank)
    with pytest.raises(ticket_bank.BankError, match="a:text"):
        ticket_bank.split_rendered(page + page, bank)


def test_lint_bank_generator_section(demo: Path):
    bank = make_bank(demo)
    page = bank.with_name("colloq1.md")
    text = page.read_text(encoding="utf-8")
    page.write_text(text.replace("{#sec:colloq1:generator}", ""), encoding="utf-8")
    res = lint(demo)
    assert res.returncode != 0
    assert "no section {#sec:colloq1:generator}" in res.stdout, res.stdout
    page.write_text(text, encoding="utf-8")
    bank.unlink()
    res = lint(demo)
    assert res.returncode != 0
    assert "section {#sec:colloq1:generator} without bank" in res.stdout, res.stdout


@pytest.mark.skipif(not HAS_TEX, reason="needs TeX")
def test_bank_questions_stay_out_of_pdf(demo: Path):
    page = make_bank(demo).with_name("colloq1.md")
    archived = page.read_text(encoding="utf-8").replace("pdf: false", "archived: true")
    page.write_text(archived, encoding="utf-8")  # only archived pages with a bank still have a PDF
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
    solution: По шагам.
""",
)


def test_bank_one_of(demo: Path):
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
        ("      - - kind: extra", "      - - kind: definition", "kind definition is already in the ticket"),
        (
            "      - - kind: extra\n          title: Задача\n          points: 2 балла\n          count: 1\n",
            "",
            "ticket[1].one_of: ",
        ),
        (
            "    kind: extra\n    topic: product",
            "    kind: proof\n    topic: product",
            "0 questions of kind extra, but the ticket needs 1",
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
    assert "ticket bank without page colloq2.md" in res.stdout
    res = lint(demo, str(demo / "prep" / "algebra" / "colloq2-bank.yaml"))
    assert res.returncode != 0
    assert "ticket bank without page colloq2.md" in res.stdout
    assert "not checked" not in res.stdout


def test_lint_bank_by_path(demo: Path):
    bank = make_bank(demo, BANK.replace("refs: [def:lec01:matrix]", "refs: [def:lec01:nope]"))
    res = lint(demo, str(bank))
    assert res.returncode != 0
    assert "label def:lec01:nope is neither" in res.stdout


OWN_TOPICS = (
    BANK.replace("ticket:", "topics:\n  product: Умножение $AB$\n  spare: Запасная\nticket:")
    .replace("    count: 2\n", "    count: 2\n    joint: true\n    solutions: true\n")
    .replace(
        "    refs: [def:lec01:matrix]\n",
        "    refs: [def:lec01:matrix]\n    answer: Таблица чисел.\n    solution: По шагам, см. [-@def:lec01:matrix].\n",
    )
    .replace("refs: [def:lec02:elem, prob:colloq1:square]", "solution: Разбор.\n    refs: [def:lec02:elem]")
)


GROUPS = """topic_groups:
  - {title: Матрицы, topics: [product]}
  - {title: Разное, topics: [spare]}
ticket:"""


@pytest.mark.parametrize(
    "old,new,expected",
    [
        ("[spare]", "[spare]", ""),
        ("[spare]", "[spare, product]", "topic_groups: product is in several groups"),
        ("[spare]", "[spare, nope]", "topic_groups: nope is not a topic of the bank"),
        (
            "  spare: Запасная\n",
            "  spare: Запасная\n  lone: Одна\n",
            "topic_groups: topic lone is in no group",
        ),
    ],
)
def test_every_topic_is_in_one_group(demo: Path, old: str, new: str, expected: str):
    path = make_bank(demo, OWN_TOPICS.replace("ticket:", GROUPS, 1).replace(old, new))
    bank = ticket_bank.load(path)
    labels = ticket_bank.Labels(
        notes={r: {"type": "definition"} for q in bank["questions"] for r in q.get("refs", [])}, own={}
    )
    errors, _ = ticket_bank.check(bank, "colloq1", labels)
    assert expected in errors if expected else errors == []


LISTS = """lists:
  definition:
    - {title: Модуль 1, questions: [elem, matrix]}
    - {title: Модуль 2, questions: [matrix]}
questions:
"""


def test_official_lists_are_exported_in_their_order(demo: Path):
    make_bank(demo, BANK.replace("questions:\n", LISTS, 1))
    res = lint(demo)
    assert res.returncode == 0, res.stdout
    res = build(demo, "--no-pdf", "--only", "prep/algebra/colloq1.md")
    assert res.returncode == 0, res.stderr
    bank = json.loads(
        (demo / "build" / "site-data" / "algebra" / "colloq1" / "bank.json").read_text(encoding="utf-8")
    )
    assert [part["questions"] for part in bank["lists"]["definition"]] == [["elem", "matrix"], ["matrix"]]


@pytest.mark.parametrize(
    "old,new,expected",
    [
        ("[elem, matrix]", "[matrix]", "question elem: not in the official lists of kind definition"),
        ("[elem, matrix]", "[elem, matrix, assoc]", "lists: definition has no question assoc"),
        ("  definition:\n    - {", "  theorem:\n    - {", "lists: kind 'theorem' is not declared in ticket"),
    ],
)
def test_lint_keeps_the_bank_within_the_official_lists(demo: Path, old: str, new: str, expected: str):
    assert old in LISTS
    make_bank(demo, BANK.replace("questions:\n", LISTS.replace(old, new, 1), 1))
    res = lint(demo)
    assert res.returncode != 0
    assert expected in res.stdout, res.stdout


SHARED = BANK.replace("    refs: [def:lec01:matrix]\n", "    answer_from: exam2/table\n")
OTHER_BANK = """questions:
  - {id: table, answer: Общий ответ., refs: [def:lec01:matrix]}
  - {id: copy, answer_from: exam3/table}
"""


def test_invalid_questions_do_not_hide_schema_errors(demo: Path):
    path = make_bank(demo, SHARED)
    path.with_name("exam2-bank.yaml").write_text("questions: 42", encoding="utf-8")
    with pytest.raises(ticket_bank.BankError, match=r"exam2-bank\.yaml.*questions"):
        ticket_bank.load(path)
    assert ticket_bank.snippets_markdown({"questions": 42}) == ""


def test_answer_from_takes_the_answer_of_another_bank(demo: Path):
    assert BANK != SHARED
    path = make_bank(demo, SHARED)
    path.with_name("exam2-bank.yaml").write_text(OTHER_BANK, encoding="utf-8")
    question = next(q for q in ticket_bank.load(path)["questions"] if q["id"] == "matrix")
    assert question["answer"] == "Общий ответ."
    assert question["refs"] == ["def:lec01:matrix"]
    assert "Что такое матрица" in question["text"]
    assert "answer_from" not in question


@pytest.mark.parametrize(
    "source,expected",
    [
        ("exam9/table", "no bank exam9-bank.yaml"),
        ("colloq1/elem", "no bank colloq1-bank.yaml"),
        ("exam2/nothing", "no such question with its own answer"),
        ("exam2/copy", "no such question with its own answer"),
        ("exam2/table\n    answer: Свой ответ.", "answer_from together with its own answer"),
    ],
)
def test_lint_catches_a_wrong_answer_from(demo: Path, source: str, expected: str):
    path = make_bank(demo, SHARED.replace("exam2/table", source))
    path.with_name("exam2-bank.yaml").write_text(OTHER_BANK, encoding="utf-8")
    res = lint(demo)
    assert res.returncode != 0
    assert expected in res.stdout, res.stdout


def make_problem_bank(demo: Path, text: str) -> None:
    """Kind `definition` holds problems here: a result and a walkthrough, so the page does not list them."""
    page = make_bank(demo, text).with_name("colloq1.md")
    source = page.read_text(encoding="utf-8")
    page.write_text(source.replace("## Формулировки {#sec:colloq1:all-definition}", ""), encoding="utf-8")


def test_bank_with_own_topics_and_solutions(demo: Path):
    make_problem_bank(demo, OWN_TOPICS)
    res = lint(demo)
    assert res.returncode == 0, res.stdout
    res = build(demo, "--no-pdf", "--only", "prep/algebra/colloq1.md")
    assert res.returncode == 0, res.stderr
    bank = json.loads(
        (demo / "build" / "site-data" / "algebra" / "colloq1" / "bank.json").read_text(encoding="utf-8")
    )
    assert bank["topic_sections"] is False
    assert bank["topics"].keys() == {"product"}  # a topic without questions is left out
    assert [part["joint"] for part in bank["ticket"]] == [False, True]
    solutions = {q["id"]: q["solution"] for q in bank["questions"]}
    assert solutions["assoc"] == ""
    assert 'data-ref="def:lec01:matrix"' in solutions["matrix"]


@pytest.mark.parametrize(
    "old,new,expected",
    [
        ("  product: Умножение $AB$\n", "", "topic='product' is not declared"),
        ("    solution: Разбор.\n", "", "solution"),
        ("    answer: Таблица чисел.\n", "", "without this pair (matrix"),
        ("Умножение $AB$", "Умножение # матриц", "YAML treats the rest of the line as a comment"),
        ("Умножение $AB$", "Умножение $AB", "topic-product: title"),
        ("    refs: [def:lec01:matrix]\n", "    refs: [prob:colloq1:square]\n", "link to lectures"),
        ("questions:\n", LISTS, "only theory has official lists"),
    ],
)
def test_lint_bank_with_own_topics_catches(demo: Path, old: str, new: str, expected: str):
    assert old in OWN_TOPICS
    make_problem_bank(demo, OWN_TOPICS.replace(old, new, 1))
    res = lint(demo)
    assert res.returncode != 0
    assert expected in res.stdout, res.stdout


@pytest.mark.parametrize(
    "body", ["x\n<!--BANK a:answer-->\ny\n<!--BANK-END-->", "  \n<!--BANK-END-->\n<!--BANK a:answer-->\ny"]
)
def test_nested_or_empty_rendered_text_is_rejected(body: str):
    bank = {"questions": [{"id": "a", "text": "x", "answer": "y"}]}
    with pytest.raises(ticket_bank.BankError):
        ticket_bank.split_rendered(f"<!--BANK a:text-->\n{body}\n<!--BANK-END-->", bank)


@pytest.mark.parametrize("text", ["questions: &a {<<: *a}", "questions: &a [*a]"])
def test_rejects_recursive_alias(tmp_path, text):
    path = tmp_path / "bank.yaml"
    path.write_text(text)
    with pytest.raises(ticket_bank.BankError, match="YAML"):
        ticket_bank.load(path)
