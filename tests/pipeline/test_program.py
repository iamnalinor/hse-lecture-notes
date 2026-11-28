"""Линтер и сборка программ курсов."""

from __future__ import annotations

import json
import shutil
from pathlib import Path

import pytest

from pipeline.support import HAS_TEX, build, lint


def test_program_builds(demo: Path):
    """program/algebra.md: своя шапка, блоки без номеров, запись в courses.json и поиске, без меток в индексе."""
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
    # замечания и примеры программы — без номеров; ссылка на конспект — как в теории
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
    """Курс без program/<course>.md: страницы нет, в courses.json пустой список."""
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
        ("# О курсе", "# Кратко", "первый раздел — «# О курсе»"),
        (
            "| | |\n|-----------|",
            "Курс.\n\n| | |\n|-----------|",
            "сводная таблица курса сразу под заголовком",
        ),
        ("# Содержание курса", "# Темы", "последний раздел — «# Содержание курса»"),
        ("course: algebra", "course: calculus", "а файл program/algebra.md"),
        ("title: ", "date: 2026-10-26\ntitle: ", "лишнее поле date"),
        ('::: {.remark title="порог"}', "::: {.definition}", "можно только remark"),
        ('::: {.remark title="порог"}', '::: {.example title="как считается"}', "можно только remark"),
        (
            '::: {.remark title="порог"}',
            "::: {.remark #rem:program:wiki}",
            "в программе блоки без меток",
        ),
        ("[-@def:lec01:matrix]", "[-@def:lec01:nope]", "ссылка @def:lec01:nope никуда не ведет"),
        (
            "# Первый семестр",
            "# Первый семестр {#sec:program:first}",
            "у заголовка: в программе своих меток нет",
        ),
        (
            "- **Матрицы.** Операции над матрицами.",
            "- **Матрицы.** Операции над [матрицами](https://example.org).",
            "ссылка в разделе «Содержание курса»",
        ),
        ("# Источники\n", "# Источники\n\nСписок.\n", "только список ссылок"),
        ("| письменный, вес 0,7 |", "| письменный, вес 0,7 (см. Р4) |", "служебное слово"),
        (
            "| письменный, вес 0,7 |",
            "| письменный, вес 0,7, уточните у лектора |",
            "«уточните у лектора»: на странице программы",
        ),
        (
            "| письменный, вес 0,7 |",
            "| письменный, вес 0,7 (по wiki курса) |",
            "«по wiki»: на странице программы",
        ),
        (
            '{.remark title="порог"}',
            '{.remark title="по каналу курса"}',
            "«по каналу»: на странице программы",
        ),
        ("- **Матрицы.**", "```tikz\n\\draw (0,0) -- (1,1);\n```\n\n- **Матрицы.**", "блок кода или рисунок"),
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
    assert "неизвестный курс physics" in res.stdout, res.stdout


@pytest.mark.skipif(not HAS_TEX, reason="нужен TeX")
def test_program_pdf(demo: Path):
    res = build(demo, "--no-html", "--strict", "--only", "program/algebra.md")
    assert res.returncode == 0, res.stderr + res.stdout
    assert (demo / "build" / "pdf" / "algebra" / "program.pdf").stat().st_size > 10_000
    tex = (demo / "build" / "tex" / "algebra" / "program.tex").read_text(encoding="utf-8")
    assert "План учебной дисциплины" in tex and "\\begin{longtable}" in tex
    assert "\\AtBeginEnvironment{longtable}{\\small}" in tex  # таблицы программы — мельче
    # «Первый семестр» → «Формула» → формула → таблица весов не разрываются страницей
    assert "\\Needspace*{20\\baselineskip}\n\n\\section{Первый" in tex
