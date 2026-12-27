import datetime
import json
import os
import re
import subprocess
from collections import Counter
from pathlib import Path
from types import SimpleNamespace

import pymupdf
import pypandoc
import pytest

from notes_build import common
from notes_build.common import CONFIG, FILTER, pdf_env, updated_date
from search_index.site import search_entries
from tests.support import HAS_TEX, HAS_TIKZ, build


def test_index_single_counter(demo: Path):
    res = build(demo, "--no-pdf", "--no-html")
    assert res.returncode == 0, res.stderr
    idx = json.loads((demo / "build" / "index.json").read_text(encoding="utf-8"))
    labels = idx["labels"]["algebra"]
    assert labels["def:lec01:matrix"]["number"] == "1.1"
    assert labels["ex:lec01:matrix"]["number"] == "1.2"
    assert labels["thm:lec01:assoc"]["number"] == "1.3"
    assert labels["eq:lec01:assoc"]["number"] == "1.4"
    assert labels["rem:lec01:noncomm"]["number"] == "1.5"
    assert labels["fig:lec01:mult"]["number"] == "1.6"
    assert labels["prob:lec01:product"]["number"] == "1.7"
    assert labels["def:lec02:elem"]["number"] == "2.1"
    assert "basis" not in labels["def:lec02:elem"]
    assert "glossary" not in idx


FIGURE_CASES = """
::: {.theorem #thm:lec02:fig-inside}
Формула и рисунок внутри блока получают номера после блока:
$$a = a.$$ {#eq:lec02:inside}

```{.tikz #fig:lec02:inside caption="внутри теоремы"}
\\begin{tikzpicture}\\draw (0,0) -- (1,1);\\end{tikzpicture}
```
:::

::: {.remark .unnumbered}
Ненумерованный блок счетчик не двигает.
:::

```{.tikz #fig:lec02:after caption="после ненумерованного блока"}
\\begin{tikzpicture}\\draw (0,0) -- (1,0);\\end{tikzpicture}
```

# Практика
"""


@pytest.mark.skipif(not HAS_TIKZ, reason="needs xelatex and dvisvgm for figures")
def test_single_counter_for_blocks_figures_equations(demo: Path):
    # Indexing and rendering must visit the nested and unnumbered blocks in the same order.
    note = demo / "notes" / "algebra" / "02_sep09_gauss.md"
    note.write_text(
        note.read_text(encoding="utf-8").replace("\n# Практика\n", FIGURE_CASES, 1), encoding="utf-8"
    )
    res = build(demo, "--no-pdf")
    assert res.returncode == 0, res.stderr
    labels = json.loads((demo / "build" / "index.json").read_text(encoding="utf-8"))["labels"]["algebra"]
    expected = {
        "def:lec02:elem": "2.1",
        "thm:lec02:fig-inside": "2.3",
        "eq:lec02:inside": "2.4",
        "fig:lec02:inside": "2.5",
        "fig:lec02:after": "2.6",
        "prob:lec02:swap": "2.7",
    }
    assert {key: labels[key]["number"] for key in expected} == expected
    frag = (demo / "build" / "site-data" / "algebra" / "02_sep09_gauss" / "fragment.html").read_text(
        encoding="utf-8"
    )
    for key, number in expected.items():
        assert f'id="{key}"' in frag
        tag = frag[frag.rindex("<", 0, frag.index(f'id="{key}"')) :]
        assert f'data-number="{number}"' in tag.split(">", 1)[0], key


@pytest.mark.skipif(not HAS_TIKZ, reason="needs xelatex and dvisvgm for figures")
def test_html_blocks_and_refs(demo: Path):
    # Exercise status placement independently of the proof in the demo lecture.
    theory = demo / "theory/algebra.md"
    ref = 'ref="thm:lec01:assoc"'
    theory.write_text(theory.read_text().replace(ref, ref + ' status="на лекции не доказывалось"'))
    res = build(demo, "--no-pdf")
    assert res.returncode == 0, res.stderr
    site = demo / "build" / "site-data"
    frag = (site / "algebra" / "01_sep03_matrices" / "fragment.html").read_text(encoding="utf-8")
    assert 'id="thm:lec01:assoc"' in frag and 'data-number="1.3"' in frag
    assert 'data-tag="misconception"' in frag
    assert "Замечание 1.5" in frag
    assert 'href="#eq:lec01:assoc"' in frag and "(1.4)" in frag
    assert "\\tag{1.4}" in frag
    sol = frag.split('class="nb-solution"', 1)[1][:200]
    assert "Решение." not in sol
    meta = json.loads((site / "algebra" / "01_sep03_matrices" / "meta.json").read_text(encoding="utf-8"))
    assert meta["lecture"] == 1 and "basis" not in meta and "based_on" not in meta
    assert meta["header_line"] == "ПИ ФКН ВШЭ 2026/27 · Алгебра · Лекция 1 · 3 сентября 2026"
    fig = meta["figures"][0]
    assert (site / "algebra" / "01_sep03_matrices" / "fig" / f"{fig['hash']}.svg").exists()
    # The caption contains math, so the alt text falls back to the figure number.
    assert 'alt="Рис. 1.6"' in frag and "c_{ij}" not in frag.split('alt="', 1)[1].split('"', 1)[0]
    frag2 = (site / "algebra" / "02_sep09_gauss" / "fragment.html").read_text(encoding="utf-8")
    assert 'href="../01_sep03_matrices/#thm:lec01:assoc"' in frag2
    assert "1.3 (лекция 1)" in frag2
    meta2 = json.loads((site / "algebra" / "02_sep09_gauss" / "meta.json").read_text(encoding="utf-8"))
    assert "Ранг матрицы $A^T$ и строки $\\varepsilon$" in [t["text"] for t in meta2["toc"]]
    ref = frag2.split('href="#sec:lec02:rank"', 1)[1].split("</a>", 1)[0]
    assert "$A^T$" not in ref and "A^T" in ref and "math" in ref
    reg = (site / "algebra" / "theory" / "fragment.html").read_text(encoding="utf-8")
    assert 'data-number="1.3"' in reg and "черновик" not in reg
    assoc_block = reg.split('id="reg-thm:lec01:assoc"', 1)[1].split('id="reg-', 1)[0]
    assert assoc_block.index("сравнить элементы") < assoc_block.index("<em>На лекции не доказывалось.</em>")
    assert 'id="reg-def:lec01:matrix" class="nb-def"' in reg
    assert 'data-type="definition"' not in reg
    assert "01_sep03_matrices/" not in reg and "Лекция" not in reg
    assert "nb-course-glossary" not in reg and not (site / "algebra" / "glossary.json").exists()
    assert "glossary" not in meta
    search = json.loads((site / "search.json").read_text(encoding="utf-8"))
    assoc = next(e for e in search if e["anchor"] == "thm:lec01:assoc")
    assert assoc["course"] == "algebra" and assoc["doc"] == "01_sep03_matrices"
    assert assoc["heading"].startswith("Теорема 1.3")
    assert any(e["doc"] == "theory" for e in search)
    prep = (site / "algebra" / "kr1" / "fragment.html").read_text(encoding="utf-8")
    assert 'id="prob:kr1:square"' in prep and "Задача\u00a02" in prep
    assert 'id="reg-thm:lec01:assoc"' in prep and 'data-number="1.3"' in prep
    assert 'id="reg-thm:lec01:assoc-2"' in prep
    assert 'href="../01_sep03_matrices/#prob:lec01:product"' in prep
    assert 'href="#prob:kr1:square"' in prep and "«1. Умножение матриц»" in " ".join(prep.split())
    assert 'class="nb-answer"' not in prep and "<em>Ответ:</em>" in prep
    pmeta = json.loads((site / "algebra" / "kr1" / "meta.json").read_text(encoding="utf-8"))
    assert pmeta["kind"] == "prep" and pmeta["lecture"] == 0
    assert pmeta["header_line"] == "ПИ ФКН ВШЭ 2026/27 · Алгебра · Подготовка к КР-1 · 7 ноября 2026"
    courses = json.loads((site / "courses.json").read_text(encoding="utf-8"))
    assert courses["preps"] == {
        "algebra": [
            {
                "id": "kr1",
                "title": "Подготовка к КР-1: Алгебра",
                "date": "2026-11-07",
                "active_until": "2026-11-07",
                "highlight_from": "2026-10-24",
                "cheatsheets": ["1side"],
                "bank": False,
                "archived": True,
            }
        ]
    }
    assert any(e["doc"] == "kr1" for e in search)
    assert "prob:kr1:square" not in json.loads((site / "index.json").read_text(encoding="utf-8"))["algebra"]


def test_search_entries():
    frag = (
        '<section id="s1" class="level1"><h1>Раздел</h1><p>Текст <span class="math inline">x^2</span>, '
        'дальше.<br />После переноса.</p><span class="math display">\\[ y \\]</span>'
        '<div id="thm:a" class="nb nb-theorem"><div class="nb-head"><span class="nb-name">Теорема 1.1'
        '</span></div><div class="nb-body"><p>Тело.</p><div class="nb-solution"><p>Решение.</p></div></div></div>'
        '<div id="reg-thm:a" class="nb"><p>Копия.</p></div><p>Хвост.</p></section>'
    )
    assert search_entries("algebra", "w", 1, frag) == [
        {
            "course": "algebra",
            "doc": "w",
            "lecture": 1,
            "anchor": "s1",
            "heading": "Раздел",
            "text": "Текст $x^2$, дальше. После переноса. Хвост.",
        },
        {
            "course": "algebra",
            "doc": "w",
            "lecture": 1,
            "anchor": "thm:a",
            "heading": "Теорема 1.1",
            "text": "Тело.",
        },
    ]


def filter_args(demo: Path, week_id: str) -> list[str]:
    """Pandoc arguments that render one demo note through the filter, as the build does."""
    return [
        "--lua-filter",
        str(FILTER),
        "-M",
        "notes_mode=render",
        "-M",
        f"notes_index={demo / 'build' / 'index.json'}",
        "-M",
        f"week_id={week_id}",
        "-M",
        f"notes_config={CONFIG}",
        "-M",
        "course=algebra",
    ]


def to_latex(demo: Path, week_id: str) -> str:
    return pypandoc.convert_file(
        str(demo / "notes" / "algebra" / f"{week_id}.md"),
        "latex",
        format="markdown",
        extra_args=filter_args(demo, week_id),
    )


def test_latex_blocks(demo: Path):
    res = build(demo, "--no-pdf", "--no-html")
    assert res.returncode == 0, res.stderr
    out = to_latex(demo, "02_sep09_gauss")
    assert "\\begin{nbblock}{definition}{}{def:lec02:elem}" in out
    assert "\\nbhead{Определение~2.1}" in out
    assert "\\begin{nbblock}{remark}{corner-case}{}" in out
    assert "(корнер-кейс)" in out
    out1 = to_latex(demo, "01_sep03_matrices")
    assert "\\begin{nbproof}{Решение}" in out1
    # The end mark belongs to the last paragraph, otherwise it can move to the next page alone.
    assert re.search(r"\S\\qedhere\{\}\n\n\\end\{nbproof\}", out1)
    order = [
        out1.index(mark)
        for mark in ("\\nbhead{Теорема~1.3", "\\tag{1.4}", "\\nbhead{Замечание~1.5", "\\nbfigcaption{1.6}")
    ]
    assert order == sorted(order)


def test_math_inside_emphasis_keeps_its_delimiters(demo: Path):
    note = demo / "notes" / "algebra" / "02_sep09_gauss.md"
    text = note.read_text(encoding="utf-8")
    note.write_text(text.replace("Ранг матрицы $A^T$ и", "Ранг *матрицы $A^T$* и"), encoding="utf-8")
    assert build(demo, "--no-pdf", "--no-html").returncode == 0
    labels = json.loads((demo / "build" / "index.json").read_text(encoding="utf-8"))["labels"]["algebra"]
    assert labels["sec:lec02:rank"]["title"] == "Ранг матрицы $A^T$ и строки $\\varepsilon$"
    out = to_latex(demo, "02_sep09_gauss")
    assert "«Ранг матрицы \\(A^T\\) и" in " ".join(out.split())


@pytest.mark.skipif(not HAS_TEX, reason="needs TeX")
def test_pdf_links_to_other_lectures_and_from_proof_headings(demo: Path):
    note = demo / "notes" / "algebra" / "02_sep09_gauss.md"
    heading = "теоремы [-@thm:lec01:assoc] по определению [-@def:lec02:elem]"
    proof = f'::: {{.proof title="{heading}"}}\nСледует из определения.\n:::\n\n# Практика'
    text = note.read_text(encoding="utf-8")
    note.write_text(text.replace("# Практика", proof, 1), encoding="utf-8")
    res = build(demo, "--no-html", "--strict", "--only", "notes/algebra/02_sep09_gauss.md")
    assert res.returncode == 0, res.stderr
    lecture = "https://hse.nalinor.dev/algebra/01_sep03_matrices/#"
    with pymupdf.open(demo / "build" / "pdf" / "algebra" / "02_sep09_gauss.pdf") as pdf:
        links = [link for page in pdf for link in page.get_links()]
    outer = Counter(link["uri"] for link in links if "uri" in link)
    assert outer == {f"{lecture}thm:lec01:assoc": 2, f"{lecture}def:lec01:matrix": 1}
    # The section and the definition of this lecture: links inside the PDF.
    assert sum("uri" not in link for link in links) == 2


def test_unresolved_ref_fails(demo: Path):
    p = demo / "notes" / "algebra" / "02_sep09_gauss.md"
    p.write_text(
        p.read_text(encoding="utf-8").replace("@def:lec01:matrix", "@def:lec01:nope"), encoding="utf-8"
    )
    res = build(demo, "--no-pdf")
    assert res.returncode != 0
    assert "unknown reference @def:lec01:nope" in res.stderr


def test_duplicate_label_fails(demo: Path):
    p = demo / "notes" / "algebra" / "02_sep09_gauss.md"
    p.write_text(
        p.read_text(encoding="utf-8").replace("#def:lec02:elem", "#def:lec01:matrix"), encoding="utf-8"
    )
    res = build(demo, "--no-pdf", "--no-html")
    assert res.returncode != 0
    assert "def:lec01:matrix" in res.stderr


def _git(repo: Path, *args: str, date: str = "2026-11-18T12:34:56+03:00") -> None:
    env = {**os.environ, "GIT_CONFIG_GLOBAL": os.devnull, "GIT_AUTHOR_DATE": date, "GIT_COMMITTER_DATE": date}
    subprocess.run(
        ["git", "-c", "user.name=test", "-c", "user.email=t@example.com", *args],
        cwd=repo,
        env=env,
        check=True,
        capture_output=True,
    )


@pytest.fixture
def dated_demo(demo: Path) -> Path:
    _git(demo, "init", "-q")
    _git(demo, "add", ".")
    _git(demo, "commit", "-qm", "notes")
    # Change one lecture and a shared TeX input. Other PDFs must keep their own dates.
    for rel in ("notes/algebra/02_sep09_gauss.md", "prep/algebra/cheatsheet/kr1-preamble.tex"):
        with (demo / rel).open("a", encoding="utf-8") as source:
            source.write("\n")
    _git(demo, "commit", "-qam", "lecture and preamble", date="2026-11-20T01:02:03+03:00")
    return demo


def test_shallow_pdf_keeps_the_callers_epoch(dated_demo: Path, monkeypatch: pytest.MonkeyPatch):
    shallow = dated_demo.parent / "shallow"
    _git(dated_demo, "clone", "--no-local", "--depth=1", ".", str(shallow))
    note = shallow / "notes/algebra/01_sep03_matrices.md"
    monkeypatch.delenv("SOURCE_DATE_EPOCH", raising=False)
    epoch = pdf_env(note).get("SOURCE_DATE_EPOCH")
    assert updated_date(note) is None
    assert epoch is None
    monkeypatch.setenv("SOURCE_DATE_EPOCH", "1700000000")
    assert pdf_env(note)["SOURCE_DATE_EPOCH"] == "1700000000"


@pytest.mark.skipif(not HAS_TEX, reason="needs TeX")
def test_pdf_builds(dated_demo: Path):
    res = build(dated_demo, "--no-html", "--strict")
    assert res.returncode == 0, res.stderr + res.stdout
    for name in ("01_sep03_matrices", "02_sep09_gauss", "theory", "kr1"):
        assert (dated_demo / "build" / "pdf" / "algebra" / f"{name}.pdf").stat().st_size > 10_000
    assert (dated_demo / "build" / "pdf" / "algebra" / "kr1-cheatsheet-1side.pdf").stat().st_size > 1_000
    for pdf in (dated_demo / "build" / "pdf" / "algebra").glob("*.pdf"):
        with pymupdf.open(pdf) as document:
            changed = pdf.stem in {"02_sep09_gauss", "kr1-cheatsheet-1side"}
            expected = "D:20261119220203" if changed else "D:20261118093456"
            assert document.metadata["creationDate"].startswith(expected), pdf


@pytest.mark.skipif(not HAS_TIKZ, reason="needs xelatex and dvisvgm for figures")
@pytest.mark.parametrize(
    "value,expected,status",
    [
        (None, [], ""),
        ("[lecture]", ["lecture"], "Сверено с лекцией"),
        ("[seminars, lecture]", ["lecture", "seminars"], "Сверено с лекцией и семинарами"),
    ],
)
def test_synced_reaches_site_and_title_not_header(demo: Path, value, expected, status):
    """The running header carries no «сверено» (owner, 30.11.2026); it stands under the title, after the update date."""
    if value:
        p = demo / "notes" / "algebra" / "01_sep03_matrices.md"
        p.write_text(
            p.read_text(encoding="utf-8").replace(
                "date: 2026-09-03", f"date: 2026-09-03\nsynced: {value}", 1
            ),
            encoding="utf-8",
        )
    res = build(demo, "--no-pdf")
    assert res.returncode == 0, res.stderr
    site = demo / "build" / "site-data"
    courses = json.loads((site / "courses.json").read_text(encoding="utf-8"))
    assert courses["lectures"]["algebra"][0]["synced"] == expected
    meta = json.loads((site / "algebra" / "01_sep03_matrices" / "meta.json").read_text(encoding="utf-8"))
    assert meta["header_line"] == "ПИ ФКН ВШЭ 2026/27 · Алгебра · Лекция 1 · 3 сентября 2026"
    # The site shows `synced` itself (lecture header): the line under the PDF title stays out of meta.json.
    assert "status_line" not in meta
    # The demo copy is not a git checkout: no update date, the status line is the sync alone.
    ast = json.loads(
        pypandoc.convert_file(
            str(demo / "notes" / "algebra" / "01_sep03_matrices.md"),
            "json",
            format="markdown",
            extra_args=filter_args(demo, "01_sep03_matrices"),
        )
    )
    assert ast["meta"].get("status_line", {}).get("c", "") == status


@pytest.mark.skipif(not HAS_TEX, reason="needs TeX")
def test_pdf_inline_code_preserves_quote_comma(demo: Path):
    note = demo / "notes" / "algebra" / "01_sep03_matrices.md"
    note.write_text(
        note.read_text(encoding="utf-8") + '\n\nПроверка кода: `printf("%d", x)`.\n',
        encoding="utf-8",
    )
    res = build(demo, "--no-html", "--only", "notes/algebra/01_sep03_matrices.md")
    assert res.returncode == 0, res.stderr
    pdf = demo / "build" / "pdf" / "algebra" / "01_sep03_matrices.pdf"
    text = "\n".join(page.get_text() for page in pymupdf.open(pdf))
    assert 'printf("%d", x)' in text, text


def test_updated_date_comes_from_git(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    outside = tmp_path.parent / f"{tmp_path.name}-plain"
    outside.mkdir()
    assert updated_date(outside / "note.md") is None  # not a checkout
    note = tmp_path / "note.md"
    _git(tmp_path, "init", "-q")
    note.write_text("a", encoding="utf-8")
    _git(tmp_path, "add", "note.md")
    _git(tmp_path, "commit", "-qm", "first")
    assert updated_date(note) == "2026-11-18"
    note.write_text("b", encoding="utf-8")
    # A real day could change between the two calls at midnight.
    today = SimpleNamespace(today=lambda day=datetime.date(2026, 11, 25): day)
    monkeypatch.setattr(common.datetime, "date", today)
    assert updated_date(note) == "2026-11-25"


def test_updated_date_counts_merge_resolution(dated_demo: Path):
    _git(dated_demo, "mv", "notes", "content")
    _git(dated_demo, "commit", "-qm", "rename", date="2026-11-20T12:00:00Z")
    note = dated_demo / "content/algebra/01_sep03_matrices.md"
    _git(dated_demo, "switch", "-c", "side")
    note.write_text("Первая версия", encoding="utf-8")
    _git(dated_demo, "commit", "-qam", "side", date="2026-11-21T12:00:00Z")
    _git(dated_demo, "switch", "-c", "other", "HEAD^")
    note.write_text("Вторая версия", encoding="utf-8")
    _git(dated_demo, "commit", "-qam", "other", date="2026-11-22T12:00:00Z")
    with pytest.raises(subprocess.CalledProcessError) as conflict:
        _git(dated_demo, "merge", "side")
    assert conflict.value.returncode == 1
    note.write_text("Общая версия", encoding="utf-8")
    _git(dated_demo, "commit", "-qam", "resolve", date="2026-11-23T12:00:00Z")
    assert updated_date(note) == "2026-11-23"


@pytest.mark.parametrize(("migrate", "expected"), [(True, "2026-11-18"), (False, "2026-11-22")])
def test_updated_date_ignores_later_root_file(dated_demo: Path, migrate: bool, expected: str):
    original = dated_demo / "notes/algebra/01_sep03_matrices.md"
    note = dated_demo / "content/notes/algebra/01_sep03_matrices.md"
    note.parent.mkdir(parents=True)
    if migrate:
        _git(dated_demo, "mv", str(original), str(note))
    else:
        note.write_text("Новый конспект", encoding="utf-8")
        _git(dated_demo, "add", str(note))
    _git(dated_demo, "commit", "-qm", "content", date="2026-11-22T12:00:00Z")
    original.write_text("Другой файл", encoding="utf-8")
    _git(dated_demo, "add", str(original))
    _git(dated_demo, "commit", "-qm", "unrelated", date="2026-11-23T12:00:00Z")
    assert updated_date(note) == expected


def test_updated_date_preserves_edited_rename(dated_demo: Path):
    note = dated_demo / "notes/algebra/renamed.md"
    _git(dated_demo, "mv", "notes/algebra/01_sep03_matrices.md", str(note))
    with note.open("a", encoding="utf-8") as file:
        file.write("\nНовая строка.\n")
    _git(dated_demo, "commit", "-qam", "rename and edit", date="2026-11-21T12:00:00Z")
    assert updated_date(note) == "2026-11-21"


def test_git_dates_ignore_only_the_content_move(dated_demo: Path):
    content = dated_demo / "content"
    content.mkdir()
    _git(dated_demo, "mv", "notes", "prep", "content/")
    _git(dated_demo, "commit", "-qm", "move", date="2026-11-22T12:00:00Z")
    note = content / "notes/algebra/01_sep03_matrices.md"
    sheets = content / "prep/algebra/cheatsheet"
    assert updated_date(note) == "2026-11-18"
    assert updated_date(sheets) == "2026-11-20"
    changed = datetime.datetime.fromisoformat("2026-11-20T01:02:03+03:00")
    assert pdf_env(sheets)["SOURCE_DATE_EPOCH"] == str(int(changed.timestamp()))

    note.write_text("Изменение", encoding="utf-8")
    _git(dated_demo, "commit", "-qam", "edit", date="2026-11-23T12:00:00Z")
    assert updated_date(note) == "2026-11-23"


def test_punctuation_after_inline_math_stays_on_its_line(demo: Path):
    res = build(demo, "--no-pdf", "--no-html")
    assert res.returncode == 0, res.stderr
    args = filter_args(demo, "01_sep03_matrices")
    text = "Пусть $k \\in \\mathbb{Z}$; тогда $a$, $b$ — числа и $c$ (вот)."
    html = pypandoc.convert_text(
        text, "html", format="markdown", extra_args=[*args, "--mathjax", "--wrap=none"]
    )
    assert '<span class="nobr"><span class="math inline">\\(k \\in \\mathbb{Z}\\)</span>;</span>' in html
    assert '<span class="nobr"><span class="math inline">\\(a\\)</span>,</span>' in html
    # The filter leaves a dash alone; the no-break space before it comes from fix_dashes.
    assert '<span class="math inline">\\(b\\)</span>\xa0—' in html
    assert '<span class="nobr"><span class="math inline">\\(c\\)</span></span>' not in html
    latex = pypandoc.convert_text(text, "latex", format="markdown", extra_args=args)
    assert "nobr" not in latex


def test_c_check_attributes_do_not_reach_the_site_html(demo: Path):
    """Attributes meant for pipeline/check_c_cpp.py must not leak into the HTML fragment."""
    res = build(demo, "--no-pdf", "--no-html")
    assert res.returncode == 0, res.stderr
    args = filter_args(demo, "01_sep03_matrices")
    text = (
        '```{.c fragment="main"}\nint x = 1;\n```\n\n'
        "::: {.example #ex:lec01:code}\n"
        '```{.c nocompile="relies on the text" warns="w" std="c23"}\nx;\n```\n'
        ":::\n"
    )
    html = pypandoc.convert_text(text, "html", format="markdown", extra_args=[*args, "--wrap=none"])
    for name in ("data-fragment", "data-nocompile", "data-warns", "data-std"):
        assert name not in html
    assert html.count('class="sourceCode c"') == 4  # pre and code of both blocks
    assert "int x = 1;" in re.sub(r"<[^>]+>", "", html)
