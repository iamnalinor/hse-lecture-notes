"""Линтер на демо-конспектах и теории."""

from __future__ import annotations

from pathlib import Path

import pytest

from pipeline.support import HAS_TEX, lint


def test_lint_demo_clean(demo: Path):
    res = lint(demo, "--strict")
    assert res.returncode == 0, res.stdout


@pytest.mark.parametrize(
    "old,new,expected",
    [
        ('tag="частое заблуждение"', 'tag="ловушка"', "неизвестная пометка"),
        ("$A = (a_{ij})$", "$A = (a_{ij}) ∈ ℝ$", "не-ASCII символы в формуле"),
        ("$A = (a_{ij})$", "$A \\boxed{x}$", "boxed"),
        ("$A = (a_{ij})$", "$A = $ таблица", "формула не распознана"),
        ("$A = (a_{ij})$", "$A \\text{ см. [-@def:lec01:matrix]}$", "внутри формулы"),
        ("Первая лекция курса", "По рекомендации Р4 первая лекция курса", "служебное слово"),
        ("#def:lec01:matrix", "#def:lec02:matrix", "номер лекции lec02"),
        ("#ex:lec01:matrix", "#thm:lec01:matrixex", "префикс ex:"),
        ("# Итоги", "# Самопроверка\n\n1. Задача.\n\n# Итоги", "раздела «# Самопроверка» больше нет"),
        ("# Итоги", "# Глоссарий\n\nТермин\n:   определение.\n\n# Итоги", "раздела «# Глоссарий» больше нет"),
        ("date: 2026-09-03", "date: 2026-09-04", "mmmDD в имени"),
        ("# Итоги", "# Выводы", "нет раздела «# Итоги»"),
        ("# Теория", "# Теория за \\$5", "литеральный знак $ в заголовке"),
        ("# Теория", "# Теория\n\n::: remark\n## Цена `$x`\n\nТекст.\n:::", "литеральный знак $ в заголовке"),
        ("date: 2026-09-03", "date: 2026-09-03\nbasis: lecture", "поле basis больше не используется"),
        ("date: 2026-09-03", "date: 2026-09-03\nsynced: true", "synced: [lecture] или"),
        ("date: 2026-09-03", "date: 2026-09-03\nsynced: []", "synced: [lecture] или"),
        ("date: 2026-09-03", "date: 2026-09-03\nsynced: lecture", "synced: [lecture] или"),
        ("date: 2026-09-03", "date: 2026-09-03\nsynced: [lecture, lecture]", "synced: [lecture] или"),
        ("date: 2026-09-03", "date: 2026-09-03\nsynced: [practice]", "synced: [lecture] или"),
        ("date: 2026-09-03", "date: 2026-09-03\nsynced: [seminars]", "только вместе с лекцией"),
        ("::: {.definition #def:lec01:matrix", "::: {.defenition #def:lec01:matrix", "неизвестный тип блока"),
    ],
)
def test_lint_catches(demo: Path, old: str, new: str, expected: str):
    p = demo / "notes" / "algebra" / "01_sep03_matrices.md"
    text = p.read_text(encoding="utf-8")
    assert old in text
    p.write_text(text.replace(old, new, 1), encoding="utf-8")
    res = lint(demo)
    assert res.returncode != 0
    assert expected in res.stdout, res.stdout


@pytest.mark.parametrize("value", ["[lecture]", "[lecture, seminars]"])
def test_lint_accepts_synced_lists(demo: Path, value: str):
    p = demo / "notes" / "algebra" / "01_sep03_matrices.md"
    p.write_text(
        p.read_text(encoding="utf-8").replace("date: 2026-09-03", f"date: 2026-09-03\nsynced: {value}", 1),
        encoding="utf-8",
    )
    res = lint(demo)
    assert res.returncode == 0, res.stdout


@pytest.mark.parametrize(
    "old,new,expected",
    [
        ("# 1. Матрицы", "# Лекция 1 — Матрицы", "заголовок теории"),
        ("# 2. Метод Гаусса", "# 3. Метод Гаусса", "из лекции 2"),
        ("# 1. Матрицы", "# 1. " + "Очень " * 12 + "длинно", "длиннее"),
        ('ref="thm:lec01:assoc"}', 'ref="thm:lec01:assoc" status="доказано в лекции 1"}', "status="),
        ("**Матрица** — таблица", "Таблица", "начинается с термина"),
        ("слева направо.", "слева направо [-@thm:lec01:assoc].", "без ссылок"),
        ("# 2. Метод Гаусса", "::: remark\nЗамечание.\n:::\n\n# 2. Метод Гаусса", "в теории только"),
    ],
)
def test_lint_theory_catches(demo: Path, old: str, new: str, expected: str):
    p = demo / "theory" / "algebra.md"
    text = p.read_text(encoding="utf-8")
    assert old in text
    p.write_text(text.replace(old, new, 1), encoding="utf-8")
    res = lint(demo)
    assert res.returncode != 0
    assert expected in res.stdout, res.stdout


@pytest.mark.skipif(not HAS_TEX, reason="нужен шрифт CMU из TeX Live")
def test_lint_missing_glyph(demo: Path):
    p = demo / "notes" / "algebra" / "01_sep03_matrices.md"
    p.write_text(
        p.read_text(encoding="utf-8").replace("Первая лекция курса", "Итак ⇒ первая лекция курса", 1),
        encoding="utf-8",
    )
    res = lint(demo)
    assert "нет в шрифте PDF" in res.stdout, res.stdout


def test_lint_exclamation_only_in_prose(demo: Path):
    """«!» в тексте — предупреждение, а оператор C в `коде` (`!=`, `!x`) — нет."""
    p = demo / "notes" / "algebra" / "01_sep03_matrices.md"
    src = p.read_text(encoding="utf-8")
    p.write_text(
        src.replace("Первая лекция курса", "Условие `a != 0` и `!x`. Первая лекция курса", 1),
        encoding="utf-8",
    )
    assert "восклицательный знак" not in lint(demo).stdout
    p.write_text(src.replace("Первая лекция курса", "Отлично! Первая лекция курса", 1), encoding="utf-8")
    assert "восклицательный знак" in lint(demo).stdout


def test_lint_weekday(demo: Path):
    src = demo / "notes" / "algebra" / "02_sep09_gauss.md"
    dst = src.with_name("02_sep10_gauss.md")
    dst.write_text(src.read_text(encoding="utf-8").replace("2026-09-09", "2026-09-10"), encoding="utf-8")
    src.unlink()
    res = lint(demo)
    assert "не день лекции курса" in res.stdout


def test_lint_duplicate_lecture_number(demo: Path):
    """Номер лекции однозначен: по нему сайт перенаправляет устаревшие адреса."""
    src = demo / "notes" / "algebra" / "02_sep09_gauss.md"
    (src.with_name("02_sep16_gauss_copy.md")).write_text(
        src.read_text(encoding="utf-8").replace("2026-09-09", "2026-09-16"), encoding="utf-8"
    )
    res = lint(demo)
    assert res.returncode != 0
    assert "две лекции с номером 02 в курсе algebra" in res.stdout, res.stdout
