import json
import re
import sys
from pathlib import Path

import pytest

from pipeline.support import HAS_TEX, ROOT, build, lint, make_colloq

sys.path.insert(0, str(ROOT / "scripts"))

from notes_build.common import PREP_IDS


@pytest.mark.skipif(not HAS_TEX, reason="нужен TeX")
def test_cheatsheet_page_count(demo: Path):
    sheet = demo / "prep" / "algebra" / "cheatsheet" / "kr1-cheatsheet-1side.tex"
    sheet.write_text(
        sheet.read_text(encoding="utf-8").replace(r"\end{document}", "\\newpage x\n\\end{document}"),
        encoding="utf-8",
    )
    res = build(demo, "--no-html", "--only", "prep/algebra/kr1.md")
    assert res.returncode != 0
    assert "2 стр., а вариант 1side — ровно 1" in res.stderr


def test_cheatsheet_unknown_variant(demo: Path):
    cheatsheet = demo / "prep" / "algebra" / "cheatsheet"
    (cheatsheet / "kr1-cheatsheet-1side.tex").rename(cheatsheet / "kr1-cheatsheet-a5.tex")
    res = build(demo, "--no-pdf")
    assert res.returncode != 0
    assert "'a5'" in res.stderr


@pytest.mark.parametrize(
    "old,new,expected",
    [
        ("#prob:kr1:square", "#prob:lec01:square", "не по схеме тип:kr1:slug"),
        ("#rem:kr1:order", "#prob:kr1:order", "префикс rem:"),
        ('ref="thm:lec01:assoc"', 'ref="thm:lec01:nope"', "не найден в конспектах"),
        ("::: solution\nПеремножаем", "::: remark\nПеремножаем", "должно идти ::: solution"),
        (
            "::: solution\nПеремножаем",
            "::: answer\n$2$\n:::\n\n::: solution\nПеремножаем",
            "блока ::: answer больше нет",
        ),
        ("# О контрольной", "# Про контрольную", "первый раздел"),
        (
            "## Как решать",
            "## Вопросы для самопроверки\n\nПочему?\n\n## Как решать",
            "тренируются генератором",
        ),
        (
            "# Пробный вариант",
            "# Блиц: формулировки\n\nТекст.\n\n# Пробный вариант",
            "тренируются генератором",
        ),
        ("::: {.theorem ref=", "::: {.theorem #thm:kr1:x title=", "без ref="),
        ("course: algebra", "course: calculus", "лежит в prep/algebra/"),
        ("date: 2026-11-07", 'date: "7 ноября"', "не в формате YYYY-MM-DD"),
        (
            "date: 2026-11-07",
            "date: 2026-11-07\nactive_until: 8.11.2026",
            "active_until='8.11.2026' не в формате",
        ),
        ("date: 2026-11-07", "date: 2026-11-07\nactive_until: 2026-11-06", "раньше даты КР"),
        (
            "date: 2026-11-07",
            "date: 2026-11-07\nactive_until: 20261108",
            "active_until=20261108 не в формате",
        ),
        (
            "date: 2026-11-07",
            "date: 2026-11-07\nactive_until: 2026-11-08 18:00:00",
            "не в формате YYYY-MM-DD",
        ),
        (
            "date: 2026-11-07",
            "date: 2026-11-07\nhighlight_from: 1.11.2026",
            "highlight_from='1.11.2026' не в формате",
        ),
        (
            "date: 2026-11-07",
            "date: 2026-11-07\nhighlight_from: 2026-11-08",
            "позже последнего дня КР 2026-11-07",
        ),
        ("date: 2026-11-07", "highlight_from: 2026-11-01", "highlight_from без date"),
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


@pytest.mark.skipif(not HAS_TEX, reason="нужен TeX для TikZ → SVG")
def test_prep_active_until(demo: Path):
    p = demo / "prep" / "algebra" / "kr1.md"
    p.write_text(
        p.read_text(encoding="utf-8").replace(
            "date: 2026-11-07\n", "date: 2026-11-07\nactive_until: 2026-11-08\n", 1
        ),
        encoding="utf-8",
    )
    assert lint(demo).returncode == 0
    res = build(demo, "--no-pdf")
    assert res.returncode == 0, res.stderr
    courses = json.loads((demo / "build" / "site-data" / "courses.json").read_text(encoding="utf-8"))
    assert courses["preps"]["algebra"][0]["active_until"] == "2026-11-08"
    assert courses["preps"]["algebra"][0]["highlight_from"] == "2026-10-24"


@pytest.mark.skipif(not HAS_TEX, reason="нужен TeX для TikZ → SVG")
def test_prep_without_date(demo: Path):
    p = demo / "prep" / "algebra" / "kr1.md"
    p.write_text(p.read_text(encoding="utf-8").replace("date: 2026-11-07\n", "", 1), encoding="utf-8")
    res = lint(demo)
    assert res.returncode == 0, res.stdout
    res = build(demo, "--no-pdf")
    assert res.returncode == 0, res.stderr
    courses = json.loads((demo / "build" / "site-data" / "courses.json").read_text(encoding="utf-8"))
    prep = courses["preps"]["algebra"][0]
    assert prep["date"] is None and prep["active_until"] is None and prep["highlight_from"] is None


def test_prep_new_scheme_tasks(demo: Path):
    p = demo / "prep" / "algebra" / "kr1.md"
    text = p.read_text(encoding="utf-8")
    new = text.replace(
        "# Умножение матриц {#sec:kr1:product}", "# Задачи\n\n## 1. Умножение матриц {#sec:kr1:product}"
    )
    p.write_text(new.replace("## Прототипы", "Примеры:"), encoding="utf-8")
    res = lint(demo)
    assert res.returncode == 0, res.stdout
    p.write_text(text.replace("## Прототипы", "Примеры:"), encoding="utf-8")
    res = lint(demo)
    assert res.returncode != 0
    assert "«# Задачи»" in res.stdout, res.stdout


def test_colloq_builds(demo: Path):
    make_colloq(demo)
    res = lint(demo)
    assert res.returncode == 0, res.stdout
    res = build(demo, "--no-pdf")
    assert res.returncode == 0, res.stderr
    site = demo / "build" / "site-data"
    frag = (site / "algebra" / "colloq1" / "fragment.html").read_text(encoding="utf-8")
    assert 'id="prob:colloq1:square"' in frag and "Задача 2" in frag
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
    assert any(e["doc"] == "colloq1" for e in search)
    index = json.loads((site / "index.json").read_text(encoding="utf-8"))["algebra"]
    assert not any(":colloq1:" in k for k in index)


def test_colloq_without_problems(demo: Path):
    p = make_colloq(demo)
    text = p.read_text(encoding="utf-8")
    p.write_text(text.replace("## Прототипы", "## Задачи"), encoding="utf-8")
    assert lint(demo).returncode == 0
    p.write_text(text.replace("## Что нужно знать", "## Теория"), encoding="utf-8")
    res = lint(demo)
    assert res.returncode != 0
    assert "нет ни раздела «# Билеты», ни подраздела «## Что нужно знать»" in res.stdout, res.stdout


def test_prep_tickets_requires_h2(demo: Path):
    p = demo / "prep" / "algebra" / "exam1.md"
    p.write_text(
        '---\ncourse: algebra\ntitle: "Подготовка к экзамену 1"\n---\n\n'
        "# Об экзамене\n\nТекст.\n\n# Билеты\n\n### 1. Вопрос\n\nОтвет.\n",
        encoding="utf-8",
    )
    res = lint(demo)
    assert res.returncode != 0
    assert "в разделе «# Билеты» нет ни одного билета уровня «## »" in res.stdout, res.stdout


@pytest.mark.parametrize(
    "old,new,expected",
    [
        ("#prob:colloq1:square", "#prob:kr1:square", "в файле colloq1.md метки вида тип:colloq1:slug"),
        ("# О коллоквиуме", "# О контрольной", "первый раздел — «# О коллоквиуме»"),
        ("active_until: 2026-11-20", "active_until: 2026-11-08", "раньше даты коллоквиума"),
        (
            "highlight_from: 2026-11-16",
            "highlight_from: 2026-11-21",
            "highlight_from=2026-11-21 позже последнего дня коллоквиума 2026-11-20",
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


@pytest.mark.skipif(not HAS_TEX, reason="нужен TeX")
def test_colloq_pdf(demo: Path):
    make_colloq(demo)
    res = build(demo, "--no-html", "--only", "prep/algebra/colloq1.md")
    assert res.returncode == 0, res.stderr
    assert (demo / "build" / "pdf" / "algebra" / "colloq1.pdf").stat().st_size > 1_000


def make_quiz(demo: Path, name: str = "quiz-o-symbols") -> Path:
    src = (demo / "prep" / "algebra" / "kr1.md").read_text(encoding="utf-8")
    text = (
        src.replace(":kr1:", f":{name}:")
        .replace("# О контрольной", "# О квизе")
        .replace(
            "date: 2026-11-07",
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
        kr.read_text(encoding="utf-8").replace("date: 2026-11-07", "quiz_number: 4\ndate: 2026-11-07"),
        encoding="utf-8",
    )
    res = lint(demo)
    assert res.returncode != 0 and "quiz_number" in res.stdout


def test_quiz_builds(demo: Path):
    make_quiz(demo)
    res = lint(demo)
    assert res.returncode == 0, res.stdout
    res = build(demo, "--no-pdf")
    assert res.returncode == 0, res.stderr
    site = demo / "build" / "site-data"
    frag = (site / "algebra" / "quiz-o-symbols" / "fragment.html").read_text(encoding="utf-8")
    assert 'id="prob:quiz-o-symbols:square"' in frag and 'href="#prob:quiz-o-symbols:square"' in frag
    meta = json.loads((site / "algebra" / "quiz-o-symbols" / "meta.json").read_text(encoding="utf-8"))
    assert meta["header_line"] == "ПИ ФКН ВШЭ 2026/27 · Алгебра · Подготовка к квизу 4 · 23.11–27.11.2026"
    courses = json.loads((site / "courses.json").read_text(encoding="utf-8"))
    assert [p["id"] for p in courses["preps"]["algebra"]] == ["kr1", "quiz-o-symbols"]
    quiz = courses["preps"]["algebra"][1]
    assert quiz["quiz_topic"] == "О-символика" and quiz["quiz_number"] == 4
    assert quiz["date"] == "2026-11-23" and quiz["active_until"] == "2026-11-27"
    assert "quiz_topic" not in courses["preps"]["algebra"][0]
    assert "quiz_number" not in courses["preps"]["algebra"][0]
    index = json.loads((site / "index.json").read_text(encoding="utf-8"))["algebra"]
    assert not any(":quiz-o-symbols:" in k for k in index)


@pytest.mark.parametrize(
    "old,new,expected",
    [
        ("#prob:quiz-o-symbols:square", "#prob:kr1:square", "метки вида тип:quiz-o-symbols:slug"),
        ("# О квизе", "# О контрольной", "первый раздел — «# О квизе»"),
        ('quiz_topic: "О-символика"\n', "", "в front matter нет поля quiz_topic"),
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
    p.write_text(text.replace("date:", 'quiz_topic: "x"\ndate:', 1), encoding="utf-8")
    res = lint(demo)
    assert res.returncode != 0
    assert "quiz_topic — только у квиза" in res.stdout, res.stdout


@pytest.mark.parametrize("name", ["quiz-unknown", "quiz1", "quiz"])
def test_quiz_unknown_name(demo: Path, name: str):
    make_quiz(demo, name)
    assert build(demo, "--no-pdf", "--no-html").returncode != 0


def test_prep_ids_match_site():
    ts = (ROOT / "web" / "src" / "domain" / "preps.ts").read_text(encoding="utf-8")
    m = re.search(r"export const PREP_IDS = \[([^\]]*)\]", ts)
    assert m, "PREP_IDS не найден в preps.ts"
    assert tuple(re.findall(r'"([^"]+)"', m.group(1))) == PREP_IDS


def test_exam_prep_lint_and_build(demo: Path):
    prep_dir = demo / "prep" / "algebra"
    prep_dir.mkdir(parents=True, exist_ok=True)
    exam = prep_dir / "exam1.md"
    exam.write_text(
        """---
course: algebra
title: "Подготовка к экзамену 1: алгебра"
date: 2026-12-21
active_until: 2026-12-30
---

# Об экзамене

Письменный экзамен в сессию.

# Билеты

## 1. Матрицы {#sec:exam1:matrices}

::: {.definition ref="def:lec01:matrix"}
:::

::: {.remark #rem:exam1:proof-matrices title="доказательство"}
Шаг 1. По определению [-@def:lec01:matrix].
:::
""",
        encoding="utf-8",
    )
    res = lint(demo, str(exam))
    assert res.returncode == 0, res.stdout
    res_b = build(demo, "--no-pdf", "--only", "prep/algebra/exam1.md")
    assert res_b.returncode == 0, res_b.stderr
    meta = json.loads(
        (demo / "build" / "site-data" / "algebra" / "exam1" / "meta.json").read_text(encoding="utf-8")
    )
    assert "Подготовка к экзамену 1" in meta["header_line"]
    assert "21.12–30.12.2026" in meta["header_line"]
