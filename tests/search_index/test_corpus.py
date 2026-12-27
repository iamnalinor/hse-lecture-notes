"""What of a note reaches the index: headings, prose, proofs, labelled figures and formulas, references."""

import re
from collections import Counter
from pathlib import Path
from typing import Any

import pytest
import yaml

from search_index import corpus
from search_index.corpus import IndexedBlock, IndexedDocument

ROOT = Path(__file__).resolve().parents[2]
Parsed = tuple[IndexedDocument, list[IndexedBlock], list[tuple[str, str]]]


def parse(tmp_path: Path, body: str) -> Parsed:
    path = tmp_path / "01_lecture.md"
    path.write_text(f"---\ntitle: Лекция\n---\n\n{body}", encoding="utf-8")
    return corpus.parse_markdown_document(path, "lecture", "algebra", "01_lecture")


def collect(tmp_path: Path, notes: dict[str, str]) -> tuple[list[IndexedBlock], set[tuple[str, str]]]:
    """Blocks, and the references between them as pairs of titles."""
    folder = tmp_path / "notes/algebra"
    folder.mkdir(parents=True)
    for name, body in notes.items():
        (folder / f"{name}.md").write_text(body, encoding="utf-8")
    _, blocks, refs = corpus.collect_corpus(tmp_path)
    titles = {b.id: b.title for b in blocks}
    return blocks, {(titles[src], titles[dst]) for src, dst in refs}


@pytest.mark.parametrize("fence", ["```", "~~~~"])
def test_code_gives_no_headings_and_no_blocks(tmp_path: Path, fence: str) -> None:
    code = f"{fence}bash\n# CMakeLists.txt\n::: {{.lemma #lem:code}}\n# end\n{fence}"
    doc, blocks, _ = parse(
        tmp_path,
        f"# Сборка {{#sec:build}}\n\n{'Описание сборки. ' * 5}\n\n{code}\n\n# Дальше {{#sec:next}}\n",
    )
    assert [h["id"] for h in doc.outline] == ["sec:build", "sec:next"]
    assert [(b.anchor_id, code in b.statement_tex) for b in blocks] == [("sec:build", True)]


def test_a_long_section_is_split_between_paragraphs_and_loses_nothing(tmp_path: Path) -> None:
    code = "```cpp\nint a;\n\nint b;\n```"
    paragraphs = [f"Абзац {i}. {'Слово и дело. ' * 40}".strip() for i in range(20)]
    prose = "\n\n".join([*paragraphs[:7], code, *paragraphs[7:], "Последнее предложение."])
    _, blocks, _ = parse(tmp_path, f"# Рассказ {{#sec:story}}\n\n{prose}\n")
    assert len(blocks) > 1
    assert "\n\n".join(b.statement_tex for b in blocks) == prose
    assert all(len(b.statement_tex) <= 4000 for b in blocks)
    assert {b.anchor_id for b in blocks} == {"sec:story"}
    assert len({b.id for b in blocks}) == len(blocks)
    assert [b.title for b in blocks] == [
        f"Рассказ (часть {i} из {len(blocks)})" for i in range(1, len(blocks) + 1)
    ]


def test_parts_of_a_service_section_keep_its_name(tmp_path: Path) -> None:
    """The chat drops such sections from its results by their exact title."""
    text = "\n\n".join(["Рассказ о прошлой лекции. " * 60] * 4)
    blocks, _ = collect(tmp_path, {"01_a": f"# Контекст\n\n{text}\n"})
    assert len(blocks) > 1
    assert {b.title for b in blocks} == {"Контекст"}
    assert not any(b.vectorize_candidate for b in blocks)


def test_text_of_an_unknown_div_and_an_orphan_proof_stay_in_the_section(tmp_path: Path) -> None:
    _, blocks, _ = parse(
        tmp_path,
        f"# Ответы {{#sec:a}}\n\n{'Вводный абзац. ' * 5}\n\n::: answers\nОтвет: 42.\n:::\n\n"
        "::: proof\nДоказательство без утверждения.\n:::\n",
    )
    [section] = blocks
    assert "Ответ: 42." in section.statement_tex
    assert "Доказательство без утверждения." in section.statement_tex


@pytest.mark.parametrize("title", ["теоремы [-@thm:x]", "[теоремы](#thm:x)"])
def test_a_proof_goes_to_the_block_its_title_names(tmp_path: Path, title: str) -> None:
    _, blocks, _ = parse(
        tmp_path,
        "::: {.theorem #thm:x}\nТеорема.\n:::\n\n::: {.lemma #lem:y}\nЛемма.\n:::\n\n"
        f'::: {{.proof title="{title}"}}\nПо лемме.\n:::\n',
    )
    assert {b.anchor_id: b.proof_tex for b in blocks} == {"thm:x": "По лемме.", "lem:y": ""}


FIGURE = (
    '```{.tikz #fig:roots caption="Корни \\\\"из единицы\\\\", см. [-@lem:y]"}\n\\draw (0,0);\n```'.replace(
        "\\\\", "\\"
    )
)


def test_labelled_figures_and_formulas_are_blocks_of_their_own(tmp_path: Path) -> None:
    blocks, refs = collect(
        tmp_path,
        {
            "01_a": "# Раздел {#sec:a}\n\n"
            f"{FIGURE}\n\n"
            '::: {.lemma #lem:y title="Лемма"}\nПо [-@eq:sum].\n\n'
            "::: proof\n$$\na + b\n$$ {#eq:sum}\n:::\n:::\n\n"
            '::: {.remark title="Замечание"}\nСм. [рисунок](#fig:roots).\n:::\n'
        },
    )
    by_anchor = {b.anchor_id: b for b in blocks if b.block_kind in {"figure", "equation"}}
    figure, equation = by_anchor["fig:roots"], by_anchor["eq:sum"]
    assert (figure.title, figure.statement_tex) == ('Корни "из единицы", см. [-@lem:y]', FIGURE)
    assert (equation.title, equation.statement_tex) == ("equation (01_a)", "a + b")
    assert {b.section_id for b in by_anchor.values()} == {"sec:a"}
    assert not any(b.vectorize_eligible or b.lemmas for b in by_anchor.values())
    assert {b.block_kind for b in blocks[-2:]} == {"figure", "equation"}
    assert {("Замечание", figure.title), ("Лемма", equation.title), (equation.title, "Лемма")} <= refs
    assert (figure.title, "Раздел") in refs


@pytest.mark.parametrize(
    ("text", "cited"),
    [
        ("Из @lem:a.", {"A"}),
        ("По [@lem:a; @lem:b, п. 2] верно.", {"A", "B"}),
        ("По [-@lem:a] и [лемме](#lem:b).", {"A", "B"}),
        ('```{.tikz #fig:x caption="см. [-@lem:a]"}\n\\draw;\n```', {"A"}),
        ("`@lem:a` и почта me@lem:b.", set()),
        ("```\n@lem:a\n```", set()),
    ],
)
def test_every_form_of_a_reference_is_an_edge(tmp_path: Path, text: str, cited: set[str]) -> None:
    _, refs = collect(
        tmp_path,
        {
            "01_a": '::: {.lemma #lem:a title="A"}\nА.\n:::\n\n::: {.lemma #lem:b title="B"}\nБ.\n:::\n',
            "02_b": f'::: {{.remark title="from"}}\n{text}\n:::\n',
        },
    )
    assert {dst for src, dst in refs if src == "from"} == cited


def test_a_reference_to_a_section_leads_to_its_prose(tmp_path: Path) -> None:
    unnamed = '::: {.remark title="Без метки"}\nЗамечание.\n:::\n'
    _, refs = collect(
        tmp_path,
        {
            "01_a": f"# Раздел {{#sec:a}}\n\n{unnamed}\n{unnamed}\n{'Проза раздела. ' * 6}\n",
            "02_b": '::: {.remark title="from"}\nСм. [-@sec:a].\n:::\n',
        },
    )
    assert refs == {("from", "Раздел")}


def test_an_anchor_of_several_other_documents_gives_no_edge(tmp_path: Path) -> None:
    same = '::: {.lemma #lem:a title="A"}\nА.\n:::\n'
    _, refs = collect(
        tmp_path, {"01_a": same, "02_b": same, "03_c": '::: {.remark title="from"}\n[-@lem:a]\n:::\n'}
    )
    assert refs == set()


def test_every_reference_of_a_question_bank_can_be_read(real_corpus: corpus.Corpus) -> None:
    """The chat gets `refs` of a sampled question and passes them to `read_block`."""
    known = {(b.course, b.anchor_id) for b in real_corpus[1]}

    def anchor(ref: str | dict[str, Any]) -> str:
        return ref if isinstance(ref, str) else ref["id"]

    refs = [
        (path.parent.name, anchor(ref))
        for path in sorted((ROOT / "content/prep").glob("*/*-bank.yaml"))
        for question in yaml.safe_load(path.read_text(encoding="utf-8"))["questions"]
        for ref in question.get("refs") or []
    ]
    assert ("algebra", "fig:lec11:roots-scheme") in refs
    assert set(refs) - known == set()


@pytest.mark.parametrize("caption", [r"r\cos\varphi", r"r\\cos\\varphi"])
def test_figure_captions_keep_tex_commands(tmp_path, caption):
    blocks, _ = collect(tmp_path, {"01_a": "# Раздел {#sec:a}\n\n" + FIGURE.replace("Корни", caption)})
    figure = next(b for b in blocks if b.block_kind == "figure")
    assert figure.title.startswith(r"r\cos\varphi ")


def test_every_document_fits_under_worker_block_cap(real_corpus: corpus.Corpus) -> None:
    """`listDocumentBlocks` caps one document read at `MAX_DOCUMENT_BLOCKS` (excluding figures and equations)."""
    source = (ROOT / "backend/src/course-repo.ts").read_text(encoding="utf-8")
    match = re.search(r"const MAX_DOCUMENT_BLOCKS = (\d+);", source)
    assert match is not None
    cap = int(match.group(1))
    counts = Counter(
        (b.course, b.doc_id) for b in real_corpus[1] if b.block_kind not in {"figure", "equation"}
    )
    over = {doc: count for doc, count in counts.items() if count > cap}
    assert over == {}, f"Documents exceed MAX_DOCUMENT_BLOCKS={cap}: {over}"
