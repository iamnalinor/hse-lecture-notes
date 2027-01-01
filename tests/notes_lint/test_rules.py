"""Rules of the linter checked in one process: the index of the demo notes is built once."""

import json
from collections.abc import Callable
from pathlib import Path
from types import SimpleNamespace
from typing import Any

import pytest

from build import build_index
from notes_build import topics
from notes_build.common import CONFIG, BuildPaths, discover
from notes_lint import common
from notes_lint.common import Report
from notes_lint.notes import lint_notes
from notes_lint.prep import lint_prep
from notes_lint.reference import lint_theory
from tests.support import lint, make_colloq

FIXTURE = Path(__file__).resolve().parents[1] / "fixtures" / "demo"
CFG: dict[str, Any] = json.loads(CONFIG.read_text(encoding="utf-8"))
type Check = Callable[[Path], Report]


@pytest.fixture(scope="module")
def check(tmp_path_factory: pytest.TempPathFactory) -> Check:
    out = tmp_path_factory.mktemp("index")
    docs = discover(FIXTURE)
    by_course = topics.load(FIXTURE)
    labels = build_index(BuildPaths.from_dirs(FIXTURE, out), docs, 2)["labels"]

    def run(path: Path) -> Report:
        rep = Report()
        kind = path.parts[-2] if path.parts[-2] == "theory" else path.parts[-3]
        if kind == "theory":
            lint_theory(path, path.name, labels, rep)
        elif kind == "prep":
            lint_prep(path, path.name, CFG, labels, rep, src=path.parents[2])
        else:
            lint_notes(path, path.name, CFG, labels, rep, by_course.get(path.parent.name, []))
        return rep

    return run


def edit(path: Path, old: str, new: str) -> Path:
    text = path.read_text(encoding="utf-8")
    assert old in text
    path.write_text(text.replace(old, new, 1), encoding="utf-8")
    return path


TIKZ_END = "\\end{tikzpicture}\n"


@pytest.mark.parametrize(
    ("old", "new", "expected"),
    [
        ("topic: matrices\n", "", "topic=None: name a topic of the course from topics.yaml: matrices, "),
        ("topic: matrices", "topic: integrals", "topic='integrals': name a topic of the course"),
        ("# Итоги", "слово " * 15_000 + "\n\n# Итоги", "AI agents read at most 90000 at once"),
        ("date: 2026-09-03", "date: 20260903", "date=20260903 is not in YYYY-MM-DD format"),
        ("date: 2026-09-03", "date: 2026-09-03 10:00:00", "is not in YYYY-MM-DD format"),
        ("date: 2026-09-03", 'date: "2026-02-30"', "no such date"),
        ("date: 2026-09-03", "date: 2026-09-03\nauthor: Я", "unknown front matter field author"),
        ("## Матрицы", "## Матрицы {#sec:lec05:no}", "lecture number lec05"),
        ("{#eq:lec01:assoc}", "{#eq:lec03:assoc}", "lecture number lec03"),
        ("#fig:lec01:mult", "#fig:lec04:mult", "lecture number lec04"),
        ("## Матрицы", "## Матрицы и [-@def:lec02:elem]", "@def:lec02:elem leads to a later lecture"),
        ('title="матрица"', 'title="перед [-@def:lec02:elem]"', "@def:lec02:elem leads to a later lecture"),
        ("на столбец $j$", "[-@def:lec02:elem]", "@def:lec02:elem leads to a later lecture"),
        ('title="матрица"', 'title="[-@def:lec01:typo]"', "reference @def:lec01:typo leads nowhere"),
        ("$A = (a_{ij})$", "$A \\text{ [-@ex:kr1:name]}$", "inside a formula"),
        ("Первая лекция", "\\textbf{Первая} лекция", "raw tex outside a formula: `\\textbf{Первая}`"),
        ('title="матрица"', r'title="$\boxed{x}$"', "boxed"),
        ('caption="Элемент', r'caption="$\boxed{x}$ Элемент', "boxed"),
        ("Первая лекция", "<b>Первая</b> лекция", "raw html outside a formula: `<b>`"),
        ("# Практика", "```{=latex}\n\\newpage\n```\n\n# Практика", "raw latex outside a formula"),
        (TIKZ_END, TIKZ_END + "\\begin{tikzpicture}\n" + TIKZ_END, "exactly one"),
        (TIKZ_END, "% " + TIKZ_END, "exactly one"),
        ("строка $i$ матрицы", "строка $i\\,j$ матрицы", "pandoc drops the backslash of `\\,`"),
        ('title="матрица"', 'title="множество $\\{0\\}$"', "pandoc drops the backslash of `\\{`"),
    ],
)
def test_note_errors(demo: Path, check: Check, old: str, new: str, expected: str):
    rep = check(edit(demo / "notes" / "algebra" / "01_sep03_matrices.md", old, new))
    assert expected in "\n".join(rep.errors)


def test_backslashes_that_reach_the_formula_are_accepted(demo: Path, check: Check):
    title = 'title="$\\varepsilon\\\\,x$ и \\"цитата\\""'
    rep = check(edit(demo / "notes" / "algebra" / "01_sep03_matrices.md", 'title="матрица"', title))
    assert rep.errors == []


def test_a_figure_must_be_mentioned_by_number(demo: Path, check: Check):
    rep = check(
        edit(demo / "notes" / "algebra" / "01_sep03_matrices.md", "На [-@fig:lec01:mult]", "На рисунке")
    )
    assert [w for w in rep.warnings if "never mentions figure fig:lec01:mult" in w]


LEMMA = "\n\n::: {.lemma #lem:lec01:later}\nЛемма.\n:::\n\n::: {.remark #rem:lec01:noncomm"


@pytest.mark.parametrize(
    ("proof", "is_error"),
    [
        ("Получаем снижение из [-@lem:lec01:later].", True),
        ("Это доказано ниже, в лемме [-@lem:lec01:later].", False),
        ("Это доказано ниже. По лемме [-@lem:lec01:later] готово.", True),
        ("Подставим [-@eq:lec01:next]. Теперь\n$$1 = 1.$$ {#eq:lec01:next}", True),
        ("Верно [-@eq:lec01:next]:\n$$1 = 1.$$ {#eq:lec01:next}", False),
    ],
)
def test_order_of_statements_in_proofs(demo: Path, check: Check, proof: str, is_error: bool):
    note = demo / "notes" / "algebra" / "01_sep03_matrices.md"
    edit(note, "*Идея:* сравниваем", f"{proof}\n\n*Идея:* сравниваем")
    rep = check(edit(note, "\n\n::: {.remark #rem:lec01:noncomm", LEMMA))
    assert ("points to a statement further down" in "\n".join(rep.errors)) is is_error


PROBLEM = "::: {.problem #prob:lec01:x}\nНайдите $x$.\n:::\n\n"
SOLUTION = "::: solution\n$x = 1$.\n:::\n\n"


@pytest.mark.parametrize(
    ("practice", "expected"),
    [
        (PROBLEM + SOLUTION, None),
        (PROBLEM.replace("Найдите $x$.", "::: remark\nВажно.\n:::") + SOLUTION, None),
        (PROBLEM + "## Дальше\n\n" + SOLUTION, "problem prob:lec01:x must be followed by ::: solution"),
        (PROBLEM + "Текст между ними.\n\n" + SOLUTION, "problem prob:lec01:x must be followed"),
        (PROBLEM + "::: solution\n:::\n\n", "the solution of problem prob:lec01:x is empty"),
    ],
)
def test_solution_follows_its_problem(demo: Path, check: Check, practice: str, expected: str | None):
    note = demo / "notes" / "algebra" / "01_sep03_matrices.md"
    rep = check(edit(note, "# Практика\n\n", f"# Практика\n\n{practice}"))
    found = [e for e in rep.errors if "prob:lec01:x" in e]
    assert (expected in found[0] if expected else True) and len(found) == (expected is not None)


@pytest.mark.parametrize(
    ("old", "new", "expected"),
    [
        (
            '{.theorem ref="thm:lec01:assoc"}',
            '{.theorem ref="def:lec01:matrix"}',
            "is a block of type definition",
        ),
        ("{.theorem ref=", r'{.theorem title="$\boxed{x}$" ref=', "boxed"),
        ("$(AB)C = A(BC)$.", "\\emph{Всегда}.", "raw tex"),
    ],
)
def test_prep_errors(demo: Path, check: Check, old: str, new: str, expected: str):
    page = make_colloq(demo)
    assert expected in "\n".join(check(edit(page, old, new)).errors)


def test_a_block_without_a_number_is_not_a_target(demo: Path, check: Check):
    page = make_colloq(demo)
    edit(page, "{.remark #rem:colloq1:proof-assoc", "{.remark .unnumbered #rem:colloq1:proof-assoc")
    edit(page, "$(AB)C = A(BC)$.", "См. [-@rem:colloq1:proof-assoc].")
    assert "reference @rem:colloq1:proof-assoc leads nowhere" in "\n".join(check(page).errors)


def test_prep_page_of_the_current_scheme_is_clean(demo: Path, check: Check):
    assert check(make_colloq(demo)).errors == []


@pytest.mark.parametrize(
    ("old", "new", "expected"),
    [
        (
            '{.definition ref="def:lec01:matrix"}',
            '{.lemma ref="def:lec01:matrix"}',
            "is a block of type definition",
        ),
        ("- Перестановки", "- По рекомендации Р4 перестановки", "service word"),
        ("- Перестановки", "- Цена \\$5. Перестановки", "formula not recognized"),
        ("- Перестановки", "- \\textbf{Перестановки}", "raw tex"),
        ("- Перестановки", "- ::: {.defenition}\n  Блок.\n  :::\n- Перестановки", "unknown block type"),
        ("course: algebra", "course: algebra\ndate: 2026-09-03", "unknown front matter field date"),
    ],
)
def test_theory_errors(demo: Path, check: Check, old: str, new: str, expected: str):
    assert expected in "\n".join(check(edit(demo / "theory" / "algebra.md", old, new)).errors)


@pytest.mark.parametrize(
    ("old", "new", "expected"),
    [
        ("lecture: 1", "lecture: abc", "01_sep03_matrices.md: lecture='abc' must be an integer"),
        ("lecture: 1", 'lecture: "1"', "01_sep03_matrices.md: lecture='1' must be an integer"),
        ("title: Матрицы", "title: [Матрицы", "01_sep03_matrices.md: front matter is not valid YAML"),
    ],
)
def test_front_matter_that_cannot_be_indexed(demo: Path, old: str, new: str, expected: str):
    edit(demo / "notes" / "algebra" / "01_sep03_matrices.md", old, new)
    res = lint(demo)
    assert res.returncode == 1
    assert expected in res.stdout


def test_extra_note_with_a_wrong_date(demo: Path):
    text = (demo / "notes" / "algebra" / "01_sep03_matrices.md").read_text(encoding="utf-8")
    extra = demo / "extra" / "vvpi" / "01_sep03_matrices.md"
    extra.parent.mkdir(parents=True)
    extra.write_text(
        text.replace("course: algebra", "course: vvpi\ncourse_name: ВВПИ")
        .replace("topic: matrices\n", "")
        .replace("2026-09-03", "завтра"),
        encoding="utf-8",
    )
    res = lint(demo, str(extra))
    assert "date='завтра' is not in YYYY-MM-DD format" in res.stdout, res.stdout + res.stderr
    assert "unknown front matter field" not in res.stdout


def fake_font(path: str) -> SimpleNamespace:
    """Every face has the dash; the bold italic one lacks the arrow."""
    chars = "—" if "cmunbi" in path else "—→"
    return SimpleNamespace(getBestCmap=lambda: {ord(ch): ch for ch in chars})


@pytest.fixture
def fonts(monkeypatch: pytest.MonkeyPatch) -> pytest.MonkeyPatch:
    monkeypatch.setattr(common, "TTFont", fake_font)
    monkeypatch.setattr(common, "find_fonts", lambda names: [f"/fonts/{n}" for n in names])
    common.font_glyphs.cache_clear()
    return monkeypatch


def test_every_face_of_the_font_must_have_the_character(fonts: pytest.MonkeyPatch):
    try:
        assert common.font_glyphs() == {
            "main": {ord("—")},
            "sans": {ord("—"), ord("→")},
            "mono": {ord("—"), ord("→")},
        }
        common.font_glyphs.cache_clear()
        fonts.setattr(common, "find_fonts", lambda _names: None)
        assert common.font_glyphs() is None
    finally:
        common.font_glyphs.cache_clear()
