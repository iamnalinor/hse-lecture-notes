import re
from pathlib import Path
from typing import Any

from notes_build.common import read_front_matter

from .common import (
    Labels,
    Node,
    Report,
    ast_of,
    check_block_type,
    check_div_classes,
    check_fields,
    check_math,
    check_raw,
    check_stray_dollar,
    check_texts,
    is_h1,
    stringify,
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
    else:
        check_block_type(rep, rel, ref, classes, course_labels)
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
    check_fields(rep, rel, meta, ("course", "title"))
    if meta.get("course") != course:
        rep.err(rel, f"course={meta.get('course')!r}, but the file is theory/{course}.md")
    course_labels = labels.get(course, {})
    lecture = None

    def check_node(n: Node) -> None:
        if n["t"] == "Cite":
            rep.err(
                rel,
                "no links in theory: the block number already matches the notes, the lecture is visible from the section",
            )
        elif n["t"] == "Math":
            check_math(rep, rel, n["c"][1])
        elif n["t"] == "Str" and "$" in n["c"]:
            check_stray_dollar(rep, rel, n["c"])
        elif n["t"] == "Div" and check_div_classes(rep, rel, n["c"][0][1]):
            _check_theory_block(rep, rel, n, course_labels, lecture)
        check_raw(rep, rel, n)

    blocks = ast_of(path)["blocks"]
    check_texts(rep, rel, blocks)
    for b in blocks:
        if is_h1(b):
            lecture = _check_theory_heading(rep, rel, b, lecture)
        walk(b, check_node)
