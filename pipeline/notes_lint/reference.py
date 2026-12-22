import re
from pathlib import Path
from typing import Any

from notes_build.common import read_front_matter

from .common import (
    Labels,
    Node,
    Report,
    ast_of,
    check_cite,
    check_math,
    check_stray_dollar,
    check_tag,
    check_texts,
    headings,
    is_h1,
    iter_nodes,
    stringify,
    text_of_block,
    walk,
    without_math,
)

THEORY_HEADING = re.compile(r"(\d+)\. \S")
THEORY_HEADING_MAX = 60
THEORY_FIRST = "Соглашения курса"
THEORY_BLOCKS = {"definition", "axiom", "theorem", "lemma", "proposition", "corollary"}
THEORY_STATUSES = (
    "без доказательства",
    "доказательство — на семинаре",
    "на лекции не доказывалось",
    "на лекции — только идея",
    "набросок доказательства",
)
THEORY_IDEA = "Идея:"
THEORY_MAX_SEMICOLONS = 1  # Two semicolons join three statements: that is a list.


def _check_theory_layout(rep: Report, rel: str, ref: str, block: Node) -> None:
    """A statement, a list of parallel facts and the proof idea must be visually separate."""
    for b in block["c"][1]:
        if b["t"] not in ("Para", "Plain"):
            continue
        if any(n["t"] == "Emph" and stringify(n["c"]).strip() == THEORY_IDEA for n in b["c"][1:]):
            rep.err(rel, f"{ref}: `*{THEORY_IDEA}*` starts its own paragraph")
        if without_math(stringify(b["c"], code=False)).count(";") > THEORY_MAX_SEMICOLONS:
            rep.err(rel, f"{ref}: three or more statements joined by `;` in one paragraph: make them a list")


def _check_theory_heading(rep: Report, rel: str, block: Node, lecture: int | None) -> int | None:
    title = stringify(block["c"][2])
    if title == THEORY_FIRST:
        return None
    m = THEORY_HEADING.match(title)
    if not m:
        rep.err(rel, f"theory heading `{title}`: expected `N. Тема` with N the lecture number")
        return lecture
    if len(title) > THEORY_HEADING_MAX:
        rep.err(
            rel,
            f"heading `{title}` is longer than {THEORY_HEADING_MAX} characters: a topic, not the lecture outline",
        )
    return int(m.group(1))


def _check_theory_block(
    rep: Report, rel: str, block: Node, course_labels: dict[str, Any], lecture: int | None
) -> None:
    classes, attrs = block["c"][0][1], dict(block["c"][0][2])
    ref = attrs.get("ref")
    if not ref or not set(classes) & THEORY_BLOCKS:
        rep.err(
            rel,
            f"block {classes or attrs}: theory has only definitions and statements with ref=; examples and remarks live in the notes",
        )
    if not ref:
        return
    if ref not in course_labels:
        rep.err(rel, f"ref={ref} not found in the course notes")
    m = re.search(r":lec(\d+):", ref)
    if m and lecture is not None and int(m.group(1)) != lecture:
        rep.err(rel, f"ref={ref} from lecture {int(m.group(1))} is in section `{lecture}. …`")
    _check_theory_layout(rep, rel, ref, block)
    status = attrs.get("status")
    if status is not None and "definition" in classes:
        rep.err(rel, f"{ref}: a definition has no status=: there is nothing to prove")
    elif status is not None and status not in THEORY_STATUSES:
        allowed = ", ".join(f"`{x}`" for x in THEORY_STATUSES)
        rep.err(
            rel,
            f"{ref}: status=`{status}`: proved in the lecture means no status=, otherwise one of: {allowed}",
        )
    if "definition" in classes:
        first = block["c"][1][0] if block["c"][1] else None
        inl = first["c"] if first and first["t"] in ("Para", "Plain") else []
        if not inl or inl[0]["t"] != "Strong":
            rep.err(rel, f"{ref}: a definition starts with the term in bold: `**Термин** — …`")


def lint_theory(path: Path, rel: str, labels: Labels, rep: Report) -> None:
    meta = read_front_matter(path)
    course = path.stem
    if meta.get("course") != course:
        rep.err(rel, f"course={meta.get('course')!r}, but the file is theory/{course}.md")
    course_labels = labels.get(course, {})
    lecture = None

    def check_inline(n: Node) -> None:
        if n["t"] == "Cite":
            rep.err(
                rel,
                "no links in theory: the block number already matches the notes, the lecture is visible from the section",
            )
        elif n["t"] == "Math":
            check_math(rep, rel, n["c"][1])

    for b in ast_of(path)["blocks"]:
        if is_h1(b):
            lecture = _check_theory_heading(rep, rel, b, lecture)
        elif b["t"] == "Div":
            _check_theory_block(rep, rel, b, course_labels, lecture)
        walk(b, check_inline)


PROGRAM_META = {"course", "title"}
PROGRAM_BLOCKS = {"remark"}  # Worked examples belong in lecture notes.
PROGRAM_FIRST, PROGRAM_LAST, PROGRAM_SOURCES = "О курсе", "Содержание курса", "Источники"
PROGRAM_META_WORDS = re.compile(
    r"(уточн[а-я]* у лектора|в программе (?:прямо )?не|в программе сказано|по программе|судя по|"
    r"по wiki|на wiki|по каналу|по календарю|по таблице планирования|сумм[а-я]* весов|сноск|звездочк)",
    re.IGNORECASE,
)
PROGRAM_LABEL_PREFIXES = ("sec:", "def:", "thm:", "prob:", "rem:", "ex:")


def _check_program_block(rep: Report, rel: str, n: Node) -> None:
    (ident, classes, kv), _ = n["c"]
    kinds = [c for c in classes if c in PROGRAM_BLOCKS]
    if not kinds:
        rep.err(
            rel,
            f"block ::: {{.{classes[0] if classes else '?'}}} in the course program: only these are allowed: "
            f"{', '.join(sorted(PROGRAM_BLOCKS))}",
        )
    if ident or dict(kv).get("ref"):
        rep.err(
            rel,
            f"block {ident or dict(kv).get('ref')} has a label: blocks in the program have no labels or ref=",
        )
    check_tag(rep, rel, dict(kv).get("tag"))


def _check_program_node(rep: Report, rel: str, n: Node, course_labels: dict[str, Any]) -> None:
    t = n["t"]
    if t == "Div":
        _check_program_block(rep, rel, n)
    elif t == "CodeBlock":
        rep.err(rel, "code block or figure in the course program: only text, tables and formulas are allowed")
    elif t == "Image":
        rep.err(rel, "image files are forbidden")
    elif t == "Header" and n["c"][1][0].startswith(PROGRAM_LABEL_PREFIXES):
        rep.err(rel, f"label {n['c'][1][0]} on a heading: the program has no labels of its own")
    elif t == "Math":
        check_math(rep, rel, n["c"][1])
    elif t == "Cite":
        check_cite(rep, rel, n, course_labels)
    elif t == "Str" and "$" in n["c"]:
        check_stray_dollar(rep, rel, n["c"])


def _check_program_meta_words(rep: Report, rel: str, blocks: list[Node]) -> None:
    texts = [text_of_block(b) for b in blocks]
    texts += [dict(n["c"][0][2]).get("title", "") for n in iter_nodes(blocks) if n["t"] == "Div"]
    for text in texts:
        for mm in PROGRAM_META_WORDS.finditer(without_math(text)):
            rep.err(
                rel,
                f"`{mm.group(0)}`: the program page has only facts, no source remarks "
                "or comments about the program itself (context/prompts/program.md)",
            )


def _check_program_outline(rep: Report, rel: str, blocks: list[Node]) -> None:
    h1 = headings(blocks, 1)
    if not h1 or h1[0] != PROGRAM_FIRST:
        rep.err(rel, f"the first section is `# {PROGRAM_FIRST}`")
    else:
        first = next(i for i, b in enumerate(blocks) if is_h1(b))
        nxt = next((b for b in blocks[first + 1 :] if b["t"] != "Para" or text_of_block(b).strip()), None)
        if nxt is None or nxt["t"] != "Table":
            rep.err(rel, f"section `# {PROGRAM_FIRST}` is the course summary table right under the heading")
    tail = h1[-2:] if h1 and h1[-1] == PROGRAM_SOURCES else h1[-1:]
    if not tail or tail[0] != PROGRAM_LAST:
        rep.err(rel, f"the last section is `# {PROGRAM_LAST}` (only `# {PROGRAM_SOURCES}` may follow it)")


def _check_program_links(rep: Report, rel: str, blocks: list[Node]) -> None:
    section = ""
    for b in blocks:
        if is_h1(b):
            section = text_of_block(b).strip()
        elif section not in (PROGRAM_FIRST, PROGRAM_SOURCES) and any(n["t"] == "Link" for n in iter_nodes(b)):
            rep.err(
                rel,
                f"link in section `{section}`: source links belong only in `# {PROGRAM_SOURCES}` at the end",
            )
        elif section == PROGRAM_SOURCES and b["t"] != "BulletList":
            rep.err(rel, f"`# {PROGRAM_SOURCES}` is only a list of links, one line per source")


def lint_program(path: Path, rel: str, cfg: dict[str, Any], labels: Labels, rep: Report) -> None:
    meta = read_front_matter(path)
    course = path.stem
    for k in sorted(PROGRAM_META):
        if meta.get(k) in (None, ""):
            rep.err(rel, f"front matter has no {k}")
    for k in sorted(set(meta) - PROGRAM_META):
        rep.err(
            rel,
            f"extra field {k} in front matter: the course program has only {', '.join(sorted(PROGRAM_META))}",
        )
    if course not in cfg["courses"]:
        rep.err(rel, f"unknown course {course}: the file must be program/<course>.md")
        return
    if meta.get("course") != course:
        rep.err(rel, f"course={meta.get('course')!r}, but the file is program/{course}.md")
    blocks = ast_of(path)["blocks"]

    course_labels = labels.get(course, {})
    walk(blocks, lambda n: _check_program_node(rep, rel, n, course_labels))
    check_texts(rep, rel, blocks)
    _check_program_meta_words(rep, rel, blocks)
    _check_program_outline(rep, rel, blocks)
    _check_program_links(rep, rel, blocks)
    if not any(b["t"] == "Table" for b in blocks):
        rep.warn(rel, "the program has no tables: assessment weights read better as a table")
