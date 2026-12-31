import re
from collections.abc import Iterable
from pathlib import Path
from typing import Any, NamedTuple

from notes_build.common import SYNCED_PARTS, read_front_matter
from notes_build.topics import FILE as TOPICS_FILE
from notes_build.topics import topic_ids

from .common import (
    EQ_LABEL_RE,
    PREFIX,
    Labels,
    Meta,
    Node,
    Report,
    ast_of,
    attribute_nodes,
    check_attribute_slashes,
    check_cite,
    check_div_classes,
    check_fields,
    check_math,
    check_practice,
    check_raw,
    check_stray_dollar,
    check_tag,
    check_texts,
    check_tikz_code,
    iter_nodes,
    parse_day,
    split_sections,
)

MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"]
FILE_RE = re.compile(r"^(\d{2})_([a-z]{3})(\d{2})_([a-z0-9]+(?:_[a-z0-9]+){0,2})$")
LABEL_RE = re.compile(r"^(def|ax|thm|lem|prop|cor|ex|rem|prob|fig|eq|sec):lec(\d{2}):[a-z0-9][a-z0-9-]*$")
REQUIRED_META = ["course", "lecture", "date", "title"]
NOTE_FIELDS = (*REQUIRED_META, "topic", "synced")
EXTRA_FIELDS = (*REQUIRED_META, "synced", "course_name")  # a course outside the catalog has no topics
REMOVED_FIELDS = ("basis", "based_on")
SUMMARY_ITEMS = range(3, 9)
# Page readers of AI agents cut a text at 100 000 characters. `MAX_CHARS` in `web/scripts/markdown-parts.ts`.
MAX_CHARS = 90_000


def check_name_and_date(
    rep: Report, rel: str, path: Path, meta: Meta, cfg: dict[str, Any], course: str
) -> None:
    m = FILE_RE.match(path.stem)
    date = parse_day(rep, rel, meta, "date")
    lecture = meta.get("lecture")
    if not m:
        rep.err(rel, "file name does not match {NN}_{mmmDD}_{slug}.md (slug: 1–3 English words joined by _)")
    else:
        nn, mon, day, _ = m.groups()
        if lecture is not None and int(nn) != lecture:
            rep.err(rel, f"number in the file name {nn} ≠ lecture: {lecture}")
        if date is not None and (MONTHS[date.month - 1] != mon or date.day != int(day)):
            rep.err(rel, f"mmmDD in the name ({mon}{day}) does not match date: {date}")
    if date is not None:
        exc = cfg.get("date_exceptions", {}).get(course, {})
        if date.weekday() != cfg["courses"][course]["weekday"] and date.isoformat() not in exc:
            rep.err(
                rel,
                f"{date} is not a lecture day of the course (weekday={date.weekday()}); "
                "record a reschedule in pipeline/templates/courses.json → date_exceptions",
            )


def check_sections(rep: Report, rel: str, blocks: list[Node], has_practice: bool) -> dict[str, list[Node]]:
    required = ["Контекст", "После прочтения ты сможешь", "Теория"]
    if has_practice:
        required.append("Практика")
    required.append("Итоги")
    sections = split_sections(blocks)
    names = [s[0] for s in sections]
    for r in required:
        if r not in names:
            rep.err(rel, f"no section `# {r}`")
    order = [n for n in names if n in required]
    if order != [r for r in required if r in names]:
        rep.err(rel, f"sections are not in skeleton order: {order}")
    for gone in ("Глоссарий", "Самопроверка"):
        if gone in names:
            rep.err(
                rel,
                f"section `# {gone}` is gone: search finds terms, readers check themselves with the `Практика` problems",
            )
    sec = dict(sections)

    if "Итоги" in sec:
        lists = [b for b in sec["Итоги"] if b["t"] == "BulletList"]
        n = len(lists[0]["c"]) if lists else 0
        if n not in SUMMARY_ITEMS:
            rep.warn(rel, f"the summary has {n} items, need 3–8")
    if "После прочтения ты сможешь" in sec:
        lists = [b for b in sec["После прочтения ты сможешь"] if b["t"] in ("BulletList", "OrderedList")]
        skills = len(lists[0]["c"] if lists[0]["t"] == "BulletList" else lists[0]["c"][1]) if lists else 0
        if skills == 0:
            rep.err(rel, "`После прочтения ты сможешь` needs a list of skills")
    return sec


def _check_removed_fields(rep: Report, rel: str, meta: Meta) -> None:
    for k in REMOVED_FIELDS:
        if k in meta:
            rep.err(rel, f"field {k} is no longer used: remove it from front matter")


def _check_synced(rep: Report, rel: str, meta: Meta) -> None:
    if "synced" not in meta:
        return
    synced = meta["synced"]
    valid = (
        isinstance(synced, list)
        and synced
        and all(isinstance(v, str) and v in SYNCED_PARTS for v in synced)
        and len(set(synced)) == len(synced)
        and "lecture" in synced
    )
    if not valid:
        rep.err(
            rel,
            f"synced={synced!r}: allowed: synced: [lecture] or synced: [lecture, seminars] "
            "(seminar check only together with the lecture); if not checked, remove the field",
        )


def _check_topic(rep: Report, rel: str, meta: Meta, course: str) -> None:
    allowed = topic_ids(course)
    if meta.get("topic") not in allowed:
        rep.err(
            rel,
            f"topic={meta.get('topic')!r}: name a topic of the course from {TOPICS_FILE.name}: {', '.join(allowed)}",
        )


def _check_length(rep: Report, rel: str, text: str) -> None:
    if len(text) > MAX_CHARS:
        rep.err(rel, f"{len(text)} characters, AI agents read at most {MAX_CHARS} at once: shorten the note")


def _check_label(rep: Report, rel: str, ident: str, prefix: str, lec_nn: str | None) -> None:
    m = LABEL_RE.match(ident)
    if not m:
        rep.err(rel, f"label {ident} does not match {prefix}:lecNN:slug")
        return
    if m.group(1) != prefix:
        rep.err(rel, f"label {ident}: the prefix here is {prefix}:")
    if lec_nn and m.group(2) != lec_nn:
        rep.err(rel, f"label {ident}: lecture number lec{m.group(2)}, but this is lecture {lec_nn}")


def _check_block(rep: Report, rel: str, n: Node, lec_nn: str | None) -> None:
    (ident, classes, kv), _ = n["c"]
    kinds = [c for c in classes if c in PREFIX]
    if not check_div_classes(rep, rel, classes):
        return
    if kinds and ident:
        _check_label(rep, rel, ident, PREFIX[kinds[0]], lec_nn)
    tag = dict(kv).get("tag")
    if tag is not None and (not kinds or kinds[0] != "remark"):
        rep.err(rel, "tag= is only allowed on remark")
    check_tag(rep, rel, tag)


def _check_tikz(rep: Report, rel: str, n: Node, lec_nn: str | None) -> None:
    (ident, classes, kv), code = n["c"]
    if "tikz" not in classes:
        return
    if not dict(kv).get("caption"):
        rep.err(rel, "the figure has no caption=")
    if not ident:
        rep.warn(rel, "the figure has no #fig:lecNN:… label: it cannot be referenced by number")
    else:
        _check_label(rep, rel, ident, "fig", lec_nn)
    check_tikz_code(rep, rel, ident, code)


def _check_node(rep: Report, rel: str, n: Node, course_labels: dict[str, Any], lec_nn: str | None) -> None:
    t = n["t"]
    if t == "Div":
        _check_block(rep, rel, n, lec_nn)
    elif t == "CodeBlock":
        _check_tikz(rep, rel, n, lec_nn)
    elif t == "Header":
        ident = n["c"][1][0]
        if ident.startswith("sec:"):
            _check_label(rep, rel, ident, "sec", lec_nn)
    elif t == "Math":
        check_math(rep, rel, n["c"][1])
    elif t == "Cite":
        check_cite(rep, rel, n, course_labels)
    elif t == "Str" and "$" in n["c"] and not n["c"].startswith("{#eq:"):
        check_stray_dollar(rep, rel, n["c"], " (space next to $ inside, or an unpaired $)")
    elif t == "Str" and EQ_LABEL_RE.fullmatch(n["c"]):
        _check_label(rep, rel, n["c"][2:-1], "eq", lec_nn)
    elif t in ("RawInline", "RawBlock"):
        check_raw(rep, rel, n)
    elif t == "Image":
        rep.err(rel, "image files are forbidden in notes: figures only as ```tikz")


STATEMENT_KINDS = {"def", "ax", "thm", "lem", "prop", "cor", "eq"}
CITE_LABEL_RE = re.compile(r"^([a-z]+):lec(\d{2}):")
BELOW_RE = re.compile(r"\bниже\b", re.IGNORECASE)
SENTENCE_END_RE = re.compile(r"[.!?][\"')»\]]*$")


def _inline_tokens(x: Any) -> list[tuple[str, Any]]:
    """Flatten inlines into ("str", text) / ("cite", ids) / ("math", None) tokens in reading order."""
    out: list[tuple[str, Any]] = []

    def go(y: Any) -> None:
        if isinstance(y, list):
            for z in y:
                go(z)
        elif isinstance(y, dict):
            t, c = y.get("t"), y.get("c")
            if t == "Str":
                out.append(("str", c))
            elif t == "Cite":
                out.append(("cite", [ci["citationId"] for ci in c[0]]))
            elif t == "Math":
                out.append(("math", None))
            elif t in ("Space", "SoftBreak", "LineBreak"):
                out.append(("str", " "))
            elif t == "Code":
                out.append(("math", None))
            elif c is not None:
                go(c)

    go(x)
    return out


class Sentence(NamedTuple):
    below: bool  # has the word `ниже`
    cites: list[str]
    labels: set[str]  # of the formulas in it


def _sentences(inlines: Any) -> list[Sentence]:
    """Split inlines into sentences.

    Sentences end at a Str token ending in . ! ? so dots inside math (separate Math nodes) never split.
    """
    result: list[Sentence] = []
    below, cites, labels = False, [], set()
    for kind, val in _inline_tokens(inlines):
        if kind == "cite":
            cites.extend(val)
        elif kind == "str":
            if EQ_LABEL_RE.fullmatch(val):
                labels.add(val[2:-1])
            below = below or BELOW_RE.search(val) is not None
            if SENTENCE_END_RE.search(val):
                result.append(Sentence(below, cites, labels))
                below, cites, labels = False, [], set()
    result.append(Sentence(below, cites, labels))
    return result


def _check_later_lectures(rep: Report, rel: str, cites: list[Node], lec_nn: str | None) -> None:
    for label in (c["citationId"] for n in cites for c in n["c"][0]):
        m = CITE_LABEL_RE.match(label)
        if m and lec_nn and m.group(2) > lec_nn:
            rep.err(
                rel,
                f"reference @{label} leads to a later lecture ({int(m.group(2))}): "
                "write it in words without a link (context/markup.md §5)",
            )


def _check_proof_order(rep: Report, rel: str, blocks: list[Node]) -> None:
    """Forbid references inside proofs to statements defined further down."""
    pos: dict[str, int] = {}
    sentences: list[tuple[int, Sentence]] = []  # of the proofs
    counter = 0

    def visit(node: Any, in_proof: bool) -> None:
        nonlocal counter
        if isinstance(node, list):
            for x in node:
                visit(x, in_proof)
            return
        if not isinstance(node, dict):
            return
        t = node.get("t")
        if t is not None:
            counter += 1
            if t == "Div":
                ident, classes, _ = node["c"][0]
                if ident:
                    pos.setdefault(ident, counter)
                in_proof = in_proof or "proof" in classes
            elif t in ("Para", "Plain"):
                # A sentence may introduce the formula it names: its labels count as defined at its start.
                for sentence in _sentences(node["c"]):
                    counter += 1
                    for label in sentence.labels:
                        pos.setdefault(label, counter)
                    if in_proof:
                        sentences.append((counter, sentence))
        for v in node.values():
            if isinstance(v, (list, dict)):
                visit(v, in_proof)

    visit(blocks, False)
    for at, (below, cites, _) in sentences:
        for label in cites:
            if not below and label.split(":")[0] in STATEMENT_KINDS and pos.get(label, 0) > at:
                rep.err(
                    rel,
                    f"reference @{label} inside a proof points to a statement further down: "
                    "name it in the same sentence with the word `ниже` or reorder",
                )


def _check_figure_mentions(rep: Report, rel: str, blocks: list[Node], cites: list[Node]) -> None:
    cited = {c["citationId"] for n in cites for c in n["c"][0]}
    for n in iter_nodes(blocks):
        if n["t"] == "CodeBlock" and "tikz" in n["c"][0][1]:
            ident = n["c"][0][0]
            if ident and ident not in cited:
                rep.warn(rel, f"the text never mentions figure {ident} by number: рис. [-@{ident}]")


def lint_notes(
    path: Path,
    rel: str,
    cfg: dict[str, Any],
    labels: Labels,
    rep: Report,
    fields: Iterable[str] = NOTE_FIELDS,
) -> None:
    meta = read_front_matter(path)
    course = path.parent.name
    for k in REQUIRED_META:
        if meta.get(k) in (None, ""):
            rep.err(rel, f"front matter has no {k}")
    if meta.get("course") != course:
        rep.err(rel, f"course={meta.get('course')!r}, but the file is in notes/{course}/")
    if course not in cfg["courses"]:
        rep.err(rel, f"unknown course {course}")
        return
    _check_removed_fields(rep, rel, meta)
    check_fields(rep, rel, {k: v for k, v in meta.items() if k not in REMOVED_FIELDS}, fields)
    check_name_and_date(rep, rel, path, meta, cfg, course)
    _check_synced(rep, rel, meta)
    if "topic" in fields:
        _check_topic(rep, rel, meta, course)

    lecture = meta.get("lecture")
    lec_nn = f"{lecture:02d}" if type(lecture) is int else None
    text = path.read_text(encoding="utf-8")
    _check_length(rep, rel, text)
    check_attribute_slashes(rep, rel, text)
    blocks = ast_of(path)["blocks"]
    sec = check_sections(rep, rel, blocks, cfg["courses"][course]["has_practice"])

    course_labels = labels.get(course, {})
    nodes = iter_nodes(blocks) + attribute_nodes(blocks)
    for n in nodes:
        _check_node(rep, rel, n, course_labels, lec_nn)
    check_texts(rep, rel, blocks)
    cites = [n for n in nodes if n["t"] == "Cite"]
    _check_later_lectures(rep, rel, cites, lec_nn)
    _check_proof_order(rep, rel, blocks)
    _check_figure_mentions(rep, rel, blocks, cites)
    if "Практика" in sec:
        check_practice(rep, rel, sec["Практика"])
