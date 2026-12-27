import json
import re
from pathlib import Path

import pytest

from notes_build import prep_event
from notes_build.common import PREP_IDS
from notes_build.site_data import prep_entries
from notes_lint import prep
from notes_lint.common import Report
from search_index.site import prep_search_entry
from tests.support import HAS_TEX, HAS_TIKZ, ROOT, build, lint, make_colloq


@pytest.mark.skipif(not HAS_TEX, reason="needs TeX")
def test_cheatsheet_page_count(demo: Path):
    sheet = demo / "prep" / "algebra" / "cheatsheet" / "kr1-cheatsheet-1side.tex"
    sheet.write_text(
        sheet.read_text(encoding="utf-8").replace(r"\end{document}", "\\newpage x\n\\end{document}"),
        encoding="utf-8",
    )
    res = build(demo, "--no-html", "--only", "prep/algebra/kr1.md")
    assert res.returncode != 0
    assert "2 pages, but variant 1side must be exactly 1" in res.stderr


@pytest.mark.skipif(not HAS_TEX, reason="needs TeX")
@pytest.mark.parametrize("layout", ["cards", "columns", "table"])
def test_cheatsheet_layout_needs_two_pages(demo: Path, layout: str):
    cheatsheet = demo / "prep" / "algebra" / "cheatsheet"
    (cheatsheet / "kr1-cheatsheet-1side.tex").rename(cheatsheet / f"kr1-cheatsheet-{layout}.tex")
    res = build(demo, "--no-html", "--only", "prep/algebra/kr1.md")
    assert res.returncode != 0
    assert f"1 pages, but variant {layout} must be exactly 2" in res.stderr


def test_cheatsheet_unknown_variant(demo: Path):
    cheatsheet = demo / "prep" / "algebra" / "cheatsheet"
    (cheatsheet / "kr1-cheatsheet-1side.tex").rename(cheatsheet / "kr1-cheatsheet-a5.tex")
    res = build(demo, "--no-pdf")
    assert res.returncode != 0
    assert "'a5'" in res.stderr


@pytest.mark.parametrize(
    "old,new,expected",
    [
        ("#prob:kr1:square", "#prob:lec01:square", "does not match type:kr1:slug"),
        ("#rem:kr1:order", "#prob:kr1:order", "is rem:"),
        ('ref="thm:lec01:assoc"', 'ref="thm:lec01:nope"', "not found in the course notes"),
        ("::: solution\nПеремножаем", "::: remark\nПеремножаем", "must be followed by ::: solution"),
        (
            "::: solution\nПеремножаем",
            "::: answer\n$2$\n:::\n\n::: solution\nПеремножаем",
            "the ::: answer block is gone",
        ),
        ("::: {.theorem ref=", "::: {.theorem #thm:kr1:x title=", "without ref="),
        ("course: algebra", "course: calculus", "the file is in prep/algebra/"),
        ("work: КР-1 }", "work: КР-1 }\ndate: 2026-11-07", "date is for quizzes only"),
        ("event: { semester: 1, work: КР-1 }\n", "", "front matter has no event"),
        ("semester: 1, work: КР-1", "work: КР-1", "must be { semester: <number>, work:"),
        (
            "work: КР-1 }",
            "work: КР-2 }",
            "no work 'КР-2' in semester 1 of pud/algebra.yaml (there are: КР-1,",
        ),
        ("semester: 1", "semester: 2", "(there are: none)"),
        ("work: КР-1 }", "work: ИДЗ }", "a deadline, not the time of an event (до 25\u00a0декабря)"),
        ("work: КР-1 }", "work: КР-1 }\nhighlight_from: 1.11.2026", "highlight_from='1.11.2026' is not in"),
        (
            "work: КР-1 }",
            "work: КР-1 }\nhighlight_from: 2026-11-08",
            "later than the last day of the midterm 2026-11-07",
        ),
        (
            "work: КР-1 }",
            "work: Коллоквиум 2 }\nhighlight_from: 2026-11-01",
            "highlight_from without date",
        ),
    ],
)
def test_lint_prep_catches(demo: Path, old: str, new: str, expected: str):
    p = demo / "prep" / "algebra" / "kr1.md"
    text = p.read_text(encoding="utf-8")
    assert old in text
    p.write_text(text.replace(old, new, 1), encoding="utf-8")
    res = lint(demo)
    assert res.returncode != 0
    assert expected in res.stdout, res.stdout


def set_exam_time(demo: Path, when: str) -> None:
    syllabus = demo / "pud" / "algebra.yaml"
    text = syllabus.read_text(encoding="utf-8")
    assert "{ date: 2026-11-07 }" in text
    syllabus.write_text(text.replace("{ date: 2026-11-07 }", when), encoding="utf-8")


@pytest.mark.skipif(not HAS_TIKZ, reason="needs xelatex and dvisvgm for figures")
@pytest.mark.parametrize(
    "when,days,label",
    [
        ("{ dates: [2026-11-07, 2026-11-08] }", ("2026-11-07", "2026-11-08", "2026-10-24"), None),
        ("{ end_of: 1 }", (None, None, None), "конец модуля 1"),
    ],
)
def test_prep_takes_its_days_from_the_syllabus(
    demo: Path, when: str, days: tuple[str | None, ...], label: str | None
):
    set_exam_time(demo, when)
    res = lint(demo)
    assert res.returncode == 0, res.stdout
    res = build(demo, "--no-pdf")
    assert res.returncode == 0, res.stderr
    courses = json.loads((demo / "build" / "site-data" / "courses.json").read_text(encoding="utf-8"))
    prep = courses["preps"]["algebra"][0]
    assert (prep["date"], prep["active_until"], prep["highlight_from"]) == days
    assert prep.get("when") == label


def test_build_fails_on_an_unknown_event(demo: Path):
    page = demo / "prep" / "algebra" / "kr1.md"
    page.write_text(page.read_text(encoding="utf-8").replace("КР-1 }", "КР-9 }"), encoding="utf-8")
    res = build(demo, "--no-pdf", "--only", "prep/algebra/kr1.md")
    assert res.returncode != 0
    assert "prep/algebra/kr1.md: event: no work 'КР-9'" in res.stderr


@pytest.mark.parametrize(
    "day,ok",
    [
        ("9–14 и 16–20 ноября", True),
        ("20 ноября", True),
        ("20 ноября, пересдача 20 января", True),
        ("8–20 ноября", False),
        ("8–14 и 16–20 ноября", False),
        ("с 9 по 14 ноября", True),
        ("с 8 по 14 ноября", False),
        ("8, 9 и 20 ноября", False),
        ("Контрольная 3, 20 ноября", True),
        ("10 декабря, пересдача 20 января", False),
        ("10 декабря", False),
        ("20 ноября 2026", True),
        ("20 ноября 2025", False),
        ("20.11.2026", True),
        ("21.11.2026", False),
        ("20 ноября, пересдача 20 января и 3 февраля", True),
    ],
)
def test_lint_compares_days_in_the_text_with_the_syllabus(demo: Path, day: str, ok: bool):
    page = make_colloq(demo)
    text = page.read_text(encoding="utf-8")
    page.write_text(text.replace("Восемь вопросов", f"Коллоквиум {day}. Восемь вопросов"), encoding="utf-8")
    res = lint(demo)
    assert (res.returncode == 0) is ok, res.stdout
    if not ok:
        named = day.removeprefix("с ").split(", пересдача", maxsplit=1)[0]
        assert f"names «{named}», the syllabus says 2026-11-09 – 2026-11-20" in res.stdout


def test_lint_reads_the_day_of_the_event_after_the_retake(demo: Path):
    page = make_colloq(demo)
    text = page.read_text(encoding="utf-8")
    days = "Пересдача 20 января, сам коллоквиум 10 декабря."
    page.write_text(text.replace("Восемь вопросов", f"{days} Восемь вопросов"), encoding="utf-8")
    assert "names «10 декабря»" in lint(demo).stdout


def test_event_with_two_times_is_ambiguous(demo: Path, monkeypatch: pytest.MonkeyPatch):
    times = [("КР-1", {"date": "2026-11-07"}), ("КР-1", {"date": "2026-11-14"}), ("КР-2", {"end_of": 2})]
    monkeypatch.setattr(prep_event.pud, "work_times", lambda _stage: iter(times))
    with pytest.raises(prep_event.EventError, match="several works 'КР-1'"):
        prep_event.load(demo, "algebra", {"semester": 1, "work": "КР-1"})
    assert prep_event.load(demo, "algebra", {"semester": 1, "work": "КР-2"}).first is None


def test_a_page_is_found_by_its_event_and_course():
    meta = {
        "course": "calculus",
        "week_id": "quiz_limits",
        "lecture": 0,
        "title": "Подготовка к квизу 5: подсчет пределов",
        "quiz_topic": "подсчет пределов",
    }
    entry = prep_search_entry(meta, {"title": "Математический анализ", "aliases": ["матан"]})
    assert (entry["doc"], entry["anchor"], entry["heading"]) == ("quiz_limits", "", meta["title"])
    assert entry["text"] == "Математический анализ матан подсчет пределов"


def test_preps_go_in_the_order_of_events():
    def prep(name: str, **fields: object) -> dict:
        return {"kind": "prep", "course": "algebra", "week_id": name, **fields}

    metas = [
        prep("exam2", when="сессия модуля 4", event_order=(4, 2)),
        prep("kr2", date="2026-12-19"),
        prep("colloq2", when="модуль 4", event_order=(4, 0)),
        prep("kr3", when="конец модуля 3", event_order=(3, 1)),
        prep("kr1", date="2026-10-24"),
    ]
    order = [p["id"] for p in prep_entries(ROOT, metas)["algebra"]]
    assert order == ["kr1", "kr2", "kr3", "colloq2", "exam2"]


@pytest.mark.parametrize(
    "old,new,expected",
    [
        ("{#sec:colloq1:generator}", "{#sec:colloq1:tickets}", "first section is the generator"),
        ("# Генератор вариантов", "# Билеты", "first section is the generator"),
        (
            "# Генератор вариантов",
            "# Правила\n\nТекст.\n\n# Генератор вариантов",
            "first section is the generator",
        ),
        ("# О коллоквиуме", "# Про коллоквиум", "the last section is"),
        ("# Теория {#sec:colloq1:theory}", "# Теория", "is outside the section {#sec:colloq1:theory}"),
        ("## 1. Умножение матриц", "## Вопросы для самопроверки", "practiced by the variant generator"),
        ("## Теоремы {#sec:colloq1:all-proof}", "", "no section {#sec:colloq1:all-proof}"),
        (
            "{#sec:colloq1:all-proof}",
            "{#sec:colloq1:all-proof}\n\n## Блоки {#sec:colloq1:all-x}",
            "no kind `x`",
        ),
        ("pdf: false\n", "", "needs `pdf: false`"),
    ],
)
def test_generator_scheme(demo: Path, old: str, new: str, expected: str):
    page = make_colloq(demo)
    text = page.read_text(encoding="utf-8")
    assert old in text
    page.write_text(text.replace(old, new, 1), encoding="utf-8")
    res = lint(demo)
    assert res.returncode != 0
    assert expected in res.stdout, res.stdout


def test_cheat_sheets_have_a_section_before_the_generator(demo: Path):
    page = make_colloq(demo)
    text = page.read_text(encoding="utf-8")
    generator = "# Генератор вариантов"
    section = "# Чит-листы {#sec:colloq1:cheatsheets}\n\nМожно распечатать обе страницы.\n\n"
    page.write_text(text.replace(generator, section + generator, 1), encoding="utf-8")
    assert "without cheat sheets" in lint(demo).stdout
    sheets = page.parent / "cheatsheet"
    (sheets / "kr1-cheatsheet-1side.tex").rename(sheets / "colloq1-cheatsheet-1side.tex")
    res = lint(demo)
    assert res.returncode == 0, res.stdout
    page.write_text(text, encoding="utf-8")
    assert "has cheat sheets but the page has no section" in lint(demo).stdout
    (sheets / "colloq1-cheatsheet-1side.tex").rename(sheets / "colloq1-cheatsheet-a5.tex")
    res = lint(demo)
    assert res.returncode != 0
    assert "cheatsheet variant must be" in res.stdout
    assert "1 errors" in res.stdout, res.stdout  # reported with the file, and the run goes on to its summary


def test_only_theory_is_listed_with_answers(demo: Path):
    page = make_colloq(demo)
    bank = page.with_name("colloq1-bank.yaml")
    text = bank.read_text(encoding="utf-8")
    own = "refs: [def:lec02:elem, prob:colloq1:square]"
    assert own in text
    # a statement with its proof is still a single answer; a result next to a walkthrough is a problem
    bank.write_text(text.replace(own, "refs: [def:lec02:elem]"), encoding="utf-8")
    assert lint(demo).returncode == 0
    problem = text.replace(own, "solution: По шагам.")
    bank.write_text(problem, encoding="utf-8")
    assert "kind definition mixes" in lint(demo).stdout
    other = "refs: [def:lec01:matrix]"
    assert other in problem
    problems = problem.replace(other, "answer: Таблица чисел.\n    solution: По шагам.")
    bank.write_text(problems, encoding="utf-8")
    assert "no kind `definition` with a single answer" in lint(demo).stdout
    bank.write_text(
        re.sub(r"(    refs: \[(?:thm|def).*\n)", "    answer: Итог.\n    solution: По шагам.\n", problems),
        encoding="utf-8",
    )
    assert "the bank has no theory questions to list there" in lint(demo).stdout


def test_page_needs_a_bank(demo: Path):
    make_colloq(demo).with_name("colloq1-bank.yaml").unlink()
    assert "without bank colloq1-bank.yaml" in lint(demo).stdout


def test_archived_page_keeps_its_old_scheme(demo: Path):
    page = demo / "prep" / "algebra" / "kr1.md"
    text = page.read_text(encoding="utf-8")
    assert "archived: true\n" in text
    assert lint(demo).returncode == 0
    page.write_text(text.replace("archived: true\n", ""), encoding="utf-8")
    assert "first section is the generator" in lint(demo).stdout
    page.write_text(text.replace("archived: true", "archived: 1"), encoding="utf-8")
    assert "archived must be a boolean" in lint(demo).stdout


@pytest.mark.skipif(not HAS_TIKZ, reason="needs xelatex and dvisvgm for figures in the full catalog")
def test_colloq_builds(demo: Path):
    make_colloq(demo)
    res = lint(demo)
    assert res.returncode == 0, res.stdout
    res = build(demo, "--no-pdf")
    assert res.returncode == 0, res.stderr
    site = demo / "build" / "site-data"
    frag = (site / "algebra" / "colloq1" / "fragment.html").read_text(encoding="utf-8")
    assert 'id="prob:colloq1:square"' in frag and "Задача 3" in frag
    assert 'href="#prob:colloq1:square"' in frag
    assert 'id="reg-thm:lec01:assoc"' in frag
    meta = json.loads((site / "algebra" / "colloq1" / "meta.json").read_text(encoding="utf-8"))
    assert meta["kind"] == "prep" and meta["lecture"] == 0
    assert meta["header_line"] == (
        "ПИ ФКН ВШЭ 2026/27 · Алгебра · Подготовка к коллоквиуму 1 · 9.11–20.11.2026"
    )
    courses = json.loads((site / "courses.json").read_text(encoding="utf-8"))
    assert [p["id"] for p in courses["preps"]["algebra"]] == ["kr1", "colloq1"]
    colloq = courses["preps"]["algebra"][1]
    assert colloq["date"] == "2026-11-09" and colloq["active_until"] == "2026-11-20"
    assert colloq["highlight_from"] == "2026-11-16"
    assert colloq["cheatsheets"] == []
    search = json.loads((site / "search.json").read_text(encoding="utf-8"))
    assert next(e["heading"] for e in search if e["doc"] == "colloq1") == meta["title"]
    index = json.loads((site / "index.json").read_text(encoding="utf-8"))["algebra"]
    assert not any(":colloq1:" in k for k in index)


@pytest.mark.parametrize(
    "old,new,expected",
    [
        ("#prob:colloq1:square", "#prob:kr1:square", "in colloq1.md labels look like type:colloq1:slug"),
        ("# О коллоквиуме", "# О контрольной", "the last section is `# О коллоквиуме`"),
        (
            "highlight_from: 2026-11-16",
            "highlight_from: 2026-11-21",
            "highlight_from=2026-11-21 later than the last day of the colloquium 2026-11-20",
        ),
    ],
)
def test_lint_colloq_catches(demo: Path, old: str, new: str, expected: str):
    p = make_colloq(demo)
    text = p.read_text(encoding="utf-8")
    assert old in text
    p.write_text(text.replace(old, new, 1), encoding="utf-8")
    res = lint(demo)
    assert res.returncode != 0
    assert expected in res.stdout, res.stdout


@pytest.mark.parametrize("name", ["colloq3", "kr4", "exam3"])
def test_prep_unknown_name(demo: Path, name: str):
    make_colloq(demo, name)
    assert build(demo, "--no-pdf", "--no-html").returncode != 0


@pytest.mark.skipif(not HAS_TEX, reason="needs TeX")
def test_archived_colloq_pdf(demo: Path):
    page = make_colloq(demo)
    page.write_text(
        page.read_text(encoding="utf-8").replace("pdf: false", "archived: true"), encoding="utf-8"
    )
    res = build(demo, "--no-html", "--only", "prep/algebra/colloq1.md")
    assert res.returncode == 0, res.stderr
    assert (demo / "build" / "pdf" / "algebra" / "colloq1.pdf").stat().st_size > 1_000


def make_quiz(demo: Path, name: str = "quiz_o_symbols") -> Path:
    src = (demo / "prep" / "algebra" / "kr1.md").read_text(encoding="utf-8")
    text = (
        src.replace(":kr1:", f":{name}:")
        .replace("archived: true\n", "")
        .replace("# О контрольной", "# О квизе")
        .replace(
            "event: { semester: 1, work: КР-1 }",
            'quiz_number: 4\nquiz_topic: "О-символика"\ndate: 2026-11-23\nactive_until: 2026-11-27\nhighlight_from: 2026-11-20',
        )
    )
    dst = demo / "prep" / "algebra" / f"{name}.md"
    dst.write_text(text, encoding="utf-8")
    return dst


def test_quiz_number_required_for_quiz_only(demo: Path):
    path = make_quiz(demo)
    ok = path.read_text(encoding="utf-8")
    for bad in ("quiz_number: 4\n", "quiz_number: 0\n", "quiz_number: два\n"):
        path.write_text(
            ok.replace("quiz_number: 4\n", "" if bad == "quiz_number: 4\n" else bad), encoding="utf-8"
        )
        res = lint(demo)
        assert res.returncode != 0 and "quiz_number" in res.stdout, bad
    path.write_text(ok, encoding="utf-8")
    kr = demo / "prep" / "algebra" / "kr1.md"
    kr.write_text(
        kr.read_text(encoding="utf-8").replace("event:", "quiz_number: 4\nevent:"),
        encoding="utf-8",
    )
    res = lint(demo)
    assert res.returncode != 0 and "quiz_number" in res.stdout


@pytest.mark.skipif(not HAS_TIKZ, reason="needs xelatex and dvisvgm for figures in the full catalog")
def test_quiz_builds(demo: Path):
    make_quiz(demo)
    res = lint(demo)
    assert res.returncode == 0, res.stdout
    res = build(demo, "--no-pdf")
    assert res.returncode == 0, res.stderr
    site = demo / "build" / "site-data"
    frag = (site / "algebra" / "quiz_o_symbols" / "fragment.html").read_text(encoding="utf-8")
    assert 'id="prob:quiz_o_symbols:square"' in frag and 'href="#prob:quiz_o_symbols:square"' in frag
    meta = json.loads((site / "algebra" / "quiz_o_symbols" / "meta.json").read_text(encoding="utf-8"))
    assert meta["header_line"] == "ПИ ФКН ВШЭ 2026/27 · Алгебра · Подготовка к квизу 4 · 23.11–27.11.2026"
    courses = json.loads((site / "courses.json").read_text(encoding="utf-8"))
    assert [p["id"] for p in courses["preps"]["algebra"]] == ["kr1", "quiz_o_symbols"]
    quiz = courses["preps"]["algebra"][1]
    assert quiz["quiz_topic"] == "О-символика" and quiz["quiz_number"] == 4
    assert quiz["date"] == "2026-11-23" and quiz["active_until"] == "2026-11-27"
    assert "quiz_topic" not in courses["preps"]["algebra"][0]
    assert "quiz_number" not in courses["preps"]["algebra"][0]
    index = json.loads((site / "index.json").read_text(encoding="utf-8"))["algebra"]
    assert not any(":quiz_o_symbols:" in k for k in index)


@pytest.mark.parametrize(
    "old,new,expected",
    [
        ("#prob:quiz_o_symbols:square", "#prob:kr1:square", "labels look like type:quiz_o_symbols:slug"),
        ("# О квизе", "# О контрольной", "the first section is `# О квизе`"),
        ('quiz_topic: "О-символика"\n', "", "front matter has no quiz_topic"),
        ("date: 2026-11-23", 'date: "23 ноября"', "is not in YYYY-MM-DD format"),
        ("date: 2026-11-23", "date: 2026-11-28", "earlier than the quiz date"),
        ("active_until: 2026-11-27", "active_until: 20261127", "active_until=20261127 is not in"),
        (
            "active_until: 2026-11-27",
            "active_until: 2026-11-27 18:00:00",
            "is not in YYYY-MM-DD format",
        ),
        ("date: 2026-11-23", "event: { semester: 1, work: КР-1 }", "a quiz has no work of its own"),
    ],
)
def test_lint_quiz_catches(demo: Path, old: str, new: str, expected: str):
    p = make_quiz(demo)
    text = p.read_text(encoding="utf-8")
    assert old in text
    p.write_text(text.replace(old, new, 1), encoding="utf-8")
    res = lint(demo)
    assert res.returncode != 0
    assert expected in res.stdout, res.stdout


def test_quiz_topic_only_on_quiz(demo: Path):
    p = demo / "prep" / "algebra" / "kr1.md"
    text = p.read_text(encoding="utf-8")
    p.write_text(text.replace("event:", 'quiz_topic: "x"\nevent:', 1), encoding="utf-8")
    res = lint(demo)
    assert res.returncode != 0
    assert "quiz_topic is for quizzes only" in res.stdout, res.stdout


@pytest.mark.parametrize("name", ["quiz_unknown", "quiz1", "quiz"])
def test_quiz_unknown_name(demo: Path, name: str):
    make_quiz(demo, name)
    assert build(demo, "--no-pdf", "--no-html").returncode != 0


def test_prep_ids_match_site():
    ts = (ROOT / "web" / "src" / "domain" / "preps.ts").read_text(encoding="utf-8")
    m = re.search(r"export const PREP_IDS = \[([^\]]*)\]", ts)
    assert m, "no PREP_IDS in preps.ts"
    assert tuple(re.findall(r'"([^"]+)"', m.group(1))) == PREP_IDS


@pytest.mark.skipif(not HAS_TIKZ, reason="needs xelatex and dvisvgm for figures in the full catalog")
def test_exam_without_pdf_next_to_an_archived_test(demo: Path):
    pud = demo / "pud" / "algebra.yaml"
    idz = "- { name: ИДЗ, weight: 0.4, when: { deadline: 2026-12-25 } }"
    exam = "- { name: Экзамен, weight: 0.2, when: { date: 2026-12-28 } }"
    text = pud.read_text(encoding="utf-8")
    assert idz in text
    pud.write_text(text.replace(idz, f"{idz.replace('0.4', '0.2')}\n      {exam}"), encoding="utf-8")
    page = make_colloq(demo, "exam1")
    page.write_text(
        page.read_text(encoding="utf-8")
        .replace("# О коллоквиуме", "# Об экзамене")
        .replace("Подготовка к коллоквиуму 1", "Подготовка к экзамену 1")
        .replace("work: Коллоквиум 1", "work: Экзамен"),
        encoding="utf-8",
    )
    res = lint(demo)
    assert res.returncode == 0, res.stdout
    res = build(demo, "--no-pdf")
    assert res.returncode == 0, res.stderr
    site = demo / "build" / "site-data"
    meta = json.loads((site / "algebra" / "exam1" / "meta.json").read_text(encoding="utf-8"))
    assert "Подготовка к экзамену 1" in meta["header_line"]
    assert "28 декабря 2026" in meta["header_line"]
    preps = json.loads((site / "courses.json").read_text(encoding="utf-8"))["preps"]["algebra"]
    flags = {prep["id"]: (prep.get("archived"), prep.get("pdf")) for prep in preps}
    assert flags == {"kr1": (True, None), "exam1": (None, False)}


@pytest.mark.parametrize("day", ["31 февраля 2027", "31 февраля", "31.02.2027", "29 февраля"])
def test_impossible_day_inside_a_syllabus_window(day: str):
    report = Report()
    prep._check_days_in_text(
        report,
        "kr",
        {"date": "2027-02-27", "active_until": "2027-03-02"},
        [{"t": "Para", "c": [{"t": "Str", "c": f"Контрольная {day}"}]}],
    )
    assert report.errors
    assert prep._is_within("02-29", "2027-03-01", "2029-01-01")
