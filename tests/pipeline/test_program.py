import json
import shutil
from pathlib import Path

import pytest

from pipeline.support import HAS_TEX, build, lint


def test_program_builds(demo: Path):
    res = lint(demo)
    assert res.returncode == 0, res.stdout
    res = build(demo, "--no-pdf")
    assert res.returncode == 0, res.stderr
    site = demo / "build" / "site-data"
    meta = json.loads((site / "algebra" / "program" / "meta.json").read_text(encoding="utf-8"))
    assert meta["kind"] == "program" and meta["lecture"] == 0 and not meta["labels"]
    assert meta["header_line"] == "ПИ ФКН ВШЭ 2026/27 · Алгебра · План учебной дисциплины"
    assert [t["text"] for t in meta["toc"] if t["level"] == 1] == [
        "О курсе",
        "Первый семестр",
        "Содержание курса",
        "Источники",
    ]
    frag = (site / "algebra" / "program" / "fragment.html").read_text(encoding="utf-8")
    assert "Замечание (порог)" in frag
    assert "data-number" not in frag
    assert 'href="../01_sep03_matrices/#def:lec01:matrix"' in frag
    assert "<table" in frag and "<th>Вес</th>" in frag.replace(' style="text-align: left;"', "")
    courses = json.loads((site / "courses.json").read_text(encoding="utf-8"))
    assert courses["programs"] == ["algebra"]
    search = json.loads((site / "search.json").read_text(encoding="utf-8"))
    assert any(e["doc"] == "program" and "120 минут" in e["text"] for e in search)
    index = json.loads((site / "index.json").read_text(encoding="utf-8"))["algebra"]
    assert all(v["week_id"] != "program" for v in index.values())
    preview = (site / "index.html").read_text(encoding="utf-8")
    assert 'href="algebra/program/"' in preview


def test_program_optional(demo: Path):
    shutil.rmtree(demo / "program")
    res = build(demo, "--no-pdf")
    assert res.returncode == 0, res.stderr
    site = demo / "build" / "site-data"
    courses = json.loads((site / "courses.json").read_text(encoding="utf-8"))
    assert courses["programs"] == []
    assert not (site / "algebra" / "program").exists()


@pytest.mark.parametrize(
    "old,new,expected",
    [
        ("# О курсе", "# Кратко", "the first section is «# О курсе»"),
        (
            "| | |\n|-----------|",
            "Курс.\n\n| | |\n|-----------|",
            "the course summary table right under the heading",
        ),
        ("# Содержание курса", "# Темы", "the last section is «# Содержание курса»"),
        ("course: algebra", "course: calculus", "but the file is program/algebra.md"),
        ("title: ", "date: 2026-10-26\ntitle: ", "extra field date"),
        ('::: {.remark title="порог"}', "::: {.definition}", "only these are allowed: remark"),
        (
            '::: {.remark title="порог"}',
            '::: {.example title="как считается"}',
            "only these are allowed: remark",
        ),
        (
            '::: {.remark title="порог"}',
            "::: {.remark #rem:program:wiki}",
            "blocks in the program have no labels",
        ),
        ("[-@def:lec01:matrix]", "[-@def:lec01:nope]", "reference @def:lec01:nope leads nowhere"),
        (
            "# Первый семестр",
            "# Первый семестр {#sec:program:first}",
            "on a heading: the program has no labels of its own",
        ),
        (
            "- **Матрицы.** Операции над матрицами.",
            "- **Матрицы.** Операции над [матрицами](https://example.org).",
            "link in section «Содержание курса»",
        ),
        ("# Источники\n", "# Источники\n\nСписок.\n", "is only a list of links"),
        ("| письменный, вес 0,7 |", "| письменный, вес 0,7 (см. Р4) |", "service word"),
        (
            "| письменный, вес 0,7 |",
            "| письменный, вес 0,7, уточните у лектора |",
            "«уточните у лектора»: the program page has only facts",
        ),
        (
            "| письменный, вес 0,7 |",
            "| письменный, вес 0,7 (по wiki курса) |",
            "«по wiki»: the program page has only facts",
        ),
        (
            '{.remark title="порог"}',
            '{.remark title="по каналу курса"}',
            "«по каналу»: the program page has only facts",
        ),
        ("- **Матрицы.**", "```tikz\n\\draw (0,0) -- (1,1);\n```\n\n- **Матрицы.**", "code block or figure"),
    ],
)
def test_lint_program_catches(demo: Path, old: str, new: str, expected: str):
    p = demo / "program" / "algebra.md"
    text = p.read_text(encoding="utf-8")
    assert old in text
    p.write_text(text.replace(old, new, 1), encoding="utf-8")
    res = lint(demo)
    assert res.returncode != 0
    assert expected in res.stdout, res.stdout


def test_lint_program_unknown_course(demo: Path):
    src = demo / "program" / "algebra.md"
    (demo / "program" / "physics.md").write_text(
        src.read_text(encoding="utf-8").replace("course: algebra", "course: physics"), encoding="utf-8"
    )
    res = lint(demo)
    assert res.returncode != 0
    assert "unknown course physics" in res.stdout, res.stdout


@pytest.mark.skipif(not HAS_TEX, reason="нужен TeX")
def test_program_pdf(demo: Path):
    res = build(demo, "--no-html", "--strict", "--only", "program/algebra.md")
    assert res.returncode == 0, res.stderr + res.stdout
    assert (demo / "build" / "pdf" / "algebra" / "program.pdf").stat().st_size > 10_000
    tex = (demo / "build" / "tex" / "algebra" / "program.tex").read_text(encoding="utf-8")
    assert "План учебной дисциплины" in tex and "\\begin{longtable}" in tex
    assert "\\AtBeginEnvironment{longtable}{\\small}" in tex
    # Keep the formula heading, equation, and grading table on the same page.
    assert "\\Needspace*{20\\baselineskip}\n\n\\section{Первый" in tex
