from pathlib import Path

import pytest

from notes_lint.common import font_glyphs
from tests.support import lint


def test_lint_demo_clean(demo: Path):
    res = lint(demo, "--strict")
    assert res.returncode == 0, res.stdout


@pytest.mark.parametrize(
    "old,new,expected",
    [
        ('tag="частое заблуждение"', 'tag="ловушка"', "unknown remark tag"),
        ("$A = (a_{ij})$", "$A = (a_{ij}) ∈ ℝ$", "non-ASCII characters in a formula"),
        ("$A = (a_{ij})$", "$A \\boxed{x}$", "boxed"),
        ("$A = (a_{ij})$", "$A = $ таблица", "formula not recognized"),
        ("$A = (a_{ij})$", "$A \\text{ см. [-@def:lec01:matrix]}$", "inside a formula"),
        ("Первая лекция курса", "По рекомендации Р4 первая лекция курса", "service word"),
        ("#def:lec01:matrix", "#def:lec02:matrix", "lecture number lec02"),
        ("#ex:lec01:matrix", "#thm:lec01:matrixex", "the prefix here is ex:"),
        ("# Итоги", "# Самопроверка\n\n1. Задача.\n\n# Итоги", "section `# Самопроверка` is gone"),
        ("# Итоги", "# Глоссарий\n\nТермин\n:   определение.\n\n# Итоги", "section `# Глоссарий` is gone"),
        ("date: 2026-09-03", "date: 2026-02-30", "01_sep03_matrices.md: front matter is not valid YAML"),
        ("date: 2026-09-03", "date: 2026-09-04", "mmmDD in the name"),
        ("# Итоги", "# Выводы", "no section `# Итоги`"),
        ("# Теория", "# Теория за \\$5", "literal $ in heading"),
        ("# Теория", "# Теория\n\n::: remark\n## Цена `$x`\n\nТекст.\n:::", "literal $ in heading"),
        ("date: 2026-09-03", "date: 2026-09-03\nbasis: lecture", "field basis is no longer used"),
        ("date: 2026-09-03", "date: 2026-09-03\nsynced: true", "allowed: synced: [lecture] or"),
        ("date: 2026-09-03", "date: 2026-09-03\nsynced: []", "allowed: synced: [lecture] or"),
        ("date: 2026-09-03", "date: 2026-09-03\nsynced: lecture", "allowed: synced: [lecture] or"),
        ("date: 2026-09-03", "date: 2026-09-03\nsynced: [lecture, lecture]", "allowed: synced: [lecture] or"),
        ("date: 2026-09-03", "date: 2026-09-03\nsynced: [practice]", "allowed: synced: [lecture] or"),
        ("date: 2026-09-03", "date: 2026-09-03\nsynced: [seminars]", "only together with the lecture"),
        ("# Теория", "# Теория\n\n- (1) первое;\n- (2) второе.", "double list marker before `первое;`"),
        ("::: {.definition #def:lec01:matrix", "::: {.defenition #def:lec01:matrix", "unknown block type"),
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


@pytest.mark.parametrize(
    "name", ["notes/algebra/09_typo.md", "notes/algebra", "prep/algebra/colloq2-bank.yaml"]
)
def test_lint_says_when_a_requested_file_is_not_checked(demo: Path, name: str):
    res = lint(demo, str(demo / name))
    assert res.returncode == 1
    assert f"{name}: ERROR: not checked" in res.stdout, res.stdout


def test_lint_keeps_the_index_of_the_build(demo: Path):
    index = demo / "build" / "index.json"
    index.parent.mkdir()
    index.write_text("{}", encoding="utf-8")
    assert lint(demo).returncode == 0
    assert index.read_text(encoding="utf-8") == "{}"
    assert [p.name for p in index.parent.iterdir()] == ["index.json"]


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
        ("# 1. Матрицы", "# Лекция 1 — Матрицы", "theory heading"),
        ("# 2. Метод Гаусса", "# 3. Метод Гаусса", "from lecture 2"),
        ("# 1. Матрицы", "# 1. " + "Очень " * 12 + "длинно", "is longer than"),
        ('ref="thm:lec01:assoc"', 'ref="thm:lec01:assoc" status="доказано в лекции 1"', "status="),
        ("**Матрица** — таблица", "Таблица", "starts with the term"),
        ('ref="def:lec01:matrix"', 'ref="def:lec01:matrix" status="без доказательства"', "has no status="),
        ("A(BC)$.\n\n*Идея:*", "A(BC)$. *Идея:*", "starts its own paragraph"),
        ("A(BC)$.", "A(BC)$; $AE = A$; $EA = A$.", "make them a list"),
        ("слева направо.", "слева направо [-@thm:lec01:assoc].", "no links in theory"),
        ("# 2. Метод Гаусса", "::: remark\nЗамечание.\n:::\n\n# 2. Метод Гаусса", "theory has only"),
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


@pytest.mark.skipif(font_glyphs() is None, reason="needs the CMU fonts of TeX Live")
def test_lint_missing_glyph(demo: Path):
    p = demo / "notes" / "algebra" / "01_sep03_matrices.md"
    p.write_text(
        p.read_text(encoding="utf-8").replace("Первая лекция курса", "Итак ⇒ первая лекция курса", 1),
        encoding="utf-8",
    )
    res = lint(demo)
    assert "missing from the PDF font" in res.stdout, res.stdout


def test_lint_exclamation_only_in_prose(demo: Path):
    p = demo / "notes" / "algebra" / "01_sep03_matrices.md"
    src = p.read_text(encoding="utf-8")
    p.write_text(
        src.replace("Первая лекция курса", "Условие `a != 0` и `!x`. Первая лекция курса", 1),
        encoding="utf-8",
    )
    assert "exclamation mark" not in lint(demo).stdout
    p.write_text(src.replace("Первая лекция курса", "Отлично! Первая лекция курса", 1), encoding="utf-8")
    assert "exclamation mark" in lint(demo).stdout


def test_lint_weekday(demo: Path):
    src = demo / "notes" / "algebra" / "02_sep09_gauss.md"
    dst = src.with_name("02_sep10_gauss.md")
    dst.write_text(src.read_text(encoding="utf-8").replace("2026-09-09", "2026-09-10"), encoding="utf-8")
    src.unlink()
    res = lint(demo)
    assert "is not a lecture day of the course" in res.stdout


def test_lint_duplicate_lecture_number(demo: Path):
    src = demo / "notes" / "algebra" / "02_sep09_gauss.md"
    (src.with_name("02_sep16_gauss_copy.md")).write_text(
        src.read_text(encoding="utf-8").replace("2026-09-09", "2026-09-16"), encoding="utf-8"
    )
    res = lint(demo)
    assert res.returncode != 0
    assert "two lectures numbered 02 in course algebra" in res.stdout, res.stdout


LATER_THM = "::: {.theorem #thm:lec01:later}\nТеорема позже.\n:::\n\n"
IDEA = "*Идея:* сравниваем элемент $(i, j)$ обеих частей."


def _lint_note(demo: Path, old: str, new: str, name: str = "01_sep03_matrices.md"):
    p = demo / "notes" / "algebra" / name
    text = p.read_text(encoding="utf-8")
    assert old in text
    p.write_text(text.replace(old, new, 1), encoding="utf-8")
    return lint(demo)


@pytest.mark.parametrize("ref", ["[-@def:lec02:elem]", "@def:lec02:elem"])
def test_lint_forward_reference_to_later_lecture(demo: Path, ref: str):
    res = _lint_note(demo, "Первая лекция курса", f"Первая лекция курса, см. {ref}")
    assert res.returncode != 0
    assert "def:lec02:elem" in res.stdout and "later lecture" in res.stdout, res.stdout


def test_lint_reference_to_earlier_lecture_is_fine(demo: Path):
    # The demo's lecture 2 already cites lec01 labels.
    assert lint(demo, "--strict").returncode == 0


@pytest.mark.parametrize("ref", ["[-@thm:lec01:later]", "@thm:lec01:later", "[-@eq:lec01:later]"])
def test_lint_forward_statement_reference_in_proof(demo: Path, ref: str):
    res = _lint_note(demo, "::: {.remark #rem:lec01:noncomm", LATER_THM + "::: {.remark #rem:lec01:noncomm")
    assert res.returncode == 0, res.stdout
    p = demo / "notes" / "algebra" / "01_sep03_matrices.md"
    text = p.read_text(encoding="utf-8")
    if ref.startswith("[-@eq"):
        text = text.replace("Теорема позже.", "Теорема позже. $$x = 1$$ {#eq:lec01:later}")
    p.write_text(text.replace(IDEA, f"Здесь нужна {ref}. {IDEA}", 1), encoding="utf-8")
    res = lint(demo)
    assert res.returncode != 0
    assert "inside a proof" in res.stdout, res.stdout


def test_lint_forward_statement_reference_in_proof_with_below(demo: Path):
    _lint_note(demo, "::: {.remark #rem:lec01:noncomm", LATER_THM + "::: {.remark #rem:lec01:noncomm")
    res = _lint_note(demo, IDEA, f"Это сделано ниже, в теореме [-@thm:lec01:later]. {IDEA}")
    assert res.returncode == 0, res.stdout


def test_lint_forward_reference_in_proof_sentence_boundary(demo: Path):
    _lint_note(demo, "::: {.remark #rem:lec01:noncomm", LATER_THM + "::: {.remark #rem:lec01:noncomm")
    res = _lint_note(demo, IDEA, f"Ниже будет другое. Нужна [-@thm:lec01:later]. {IDEA}")
    assert res.returncode != 0
    assert "inside a proof" in res.stdout, res.stdout


def test_lint_forward_remark_reference_in_proof_is_fine(demo: Path):
    res = _lint_note(demo, IDEA, f"Смотри [-@rem:lec01:noncomm] и [-@fig:lec01:mult]. {IDEA}")
    assert res.returncode == 0, res.stdout


def test_lint_forward_statement_reference_outside_proof_is_fine(demo: Path):
    _lint_note(demo, "::: {.remark #rem:lec01:noncomm", LATER_THM + "::: {.remark #rem:lec01:noncomm")
    res = _lint_note(demo, "Нет: см. пример ниже", "Нет: см. [-@thm:lec01:later] и пример ниже")
    assert res.returncode == 0, res.stdout


def test_lint_backward_statement_reference_in_proof_is_fine(demo: Path):
    res = _lint_note(demo, IDEA, f"По [-@def:lec01:matrix] так. {IDEA}")
    assert res.returncode == 0, res.stdout
