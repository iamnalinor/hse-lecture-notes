import datetime as dt
import re
from pathlib import Path
from typing import Any

from notes_build.common import SYNCED_PARTS, read_front_matter

from .common import (
    EQ_LABEL_RE,
    PREFIX,
    Labels,
    Meta,
    Node,
    Report,
    ast_of,
    check_cite,
    check_div_classes,
    check_math,
    check_practice,
    check_stray_dollar,
    check_tag,
    check_texts,
    split_sections,
    walk,
)

MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"]
FILE_RE = re.compile(r"^(\d{2})_([a-z]{3})(\d{2})_([a-z0-9]+(?:_[a-z0-9]+){0,2})$")
LABEL_RE = re.compile(r"^(def|ax|thm|lem|prop|cor|ex|rem|prob|fig|eq|sec):lec(\d{2}):[a-z0-9][a-z0-9-]*$")
REQUIRED_META = ["course", "lecture", "date", "title"]
SUMMARY_ITEMS = range(3, 9)


def check_name_and_date(
    rep: Report, rel: str, path: Path, meta: Meta, cfg: dict[str, Any], course: str
) -> None:
    m = FILE_RE.match(path.stem)
    date = meta.get("date")
    if isinstance(date, str):
        try:
            date = dt.date.fromisoformat(date)
        except ValueError:
            rep.err(rel, f"date={date!r} is not in YYYY-MM-DD format")
            date = None
    lecture = meta.get("lecture")
    if not m:
        rep.err(rel, "file name does not match {NN}_{mmmDD}_{slug}.md (slug: 1–3 English words joined by _)")
    else:
        nn, mon, day, _ = m.groups()
        if lecture is not None and int(nn) != int(lecture):
            rep.err(rel, f"number in the file name {nn} ≠ lecture: {lecture}")
        if isinstance(date, dt.date) and (MONTHS[date.month - 1] != mon or date.day != int(day)):
            rep.err(rel, f"mmmDD in the name ({mon}{day}) does not match date: {date}")
    if isinstance(date, dt.date):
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
    for k in ("basis", "based_on"):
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


def _check_block(rep: Report, rel: str, n: Node, lec_nn: str | None) -> None:
    (ident, classes, kv), _ = n["c"]
    kinds = [c for c in classes if c in PREFIX]
    if not check_div_classes(rep, rel, classes):
        return
    if kinds and ident:
        lm = LABEL_RE.match(ident)
        if not lm:
            rep.err(rel, f"label {ident} does not match type:lecNN:slug")
        else:
            if lm.group(1) != PREFIX[kinds[0]]:
                rep.err(rel, f"label {ident}: the prefix for {kinds[0]} is {PREFIX[kinds[0]]}:")
            if lec_nn and lm.group(2) != lec_nn:
                rep.err(rel, f"label {ident}: lecture number lec{lm.group(2)}, but this is lecture {lec_nn}")
    tag = dict(kv).get("tag")
    if tag is not None and (not kinds or kinds[0] != "remark"):
        rep.err(rel, "tag= is only allowed on remark")
    check_tag(rep, rel, tag)


def _check_tikz(rep: Report, rel: str, n: Node) -> None:
    (ident, classes, kv), code = n["c"]
    if "tikz" not in classes:
        return
    if not dict(kv).get("caption"):
        rep.err(rel, "the figure has no caption=")
    if not ident:
        rep.warn(rel, "the figure has no #fig:lecNN:… label: it cannot be referenced by number")
    elif not LABEL_RE.match(ident) or not ident.startswith("fig:"):
        rep.err(rel, f"figure label {ident} does not match fig:lecNN:slug")
    if "\\begin{tikzpicture}" not in code:
        rep.err(rel, "a tikz block must contain \\begin{tikzpicture}…\\end{tikzpicture}")


def _check_node(rep: Report, rel: str, n: Node, course_labels: dict[str, Any], lec_nn: str | None) -> None:
    t = n["t"]
    if t == "Div":
        _check_block(rep, rel, n, lec_nn)
    elif t == "CodeBlock":
        _check_tikz(rep, rel, n)
    elif t == "Header":
        ident = n["c"][1][0]
        if ident.startswith("sec:") and not LABEL_RE.match(ident):
            rep.err(rel, f"section label {ident} does not match sec:lecNN:slug")
    elif t == "Math":
        check_math(rep, rel, n["c"][1])
    elif t == "Cite":
        check_cite(rep, rel, n, course_labels)
    elif t == "Str" and "$" in n["c"] and not n["c"].startswith("{#eq:"):
        check_stray_dollar(rep, rel, n["c"], " (space next to $ inside, or an unpaired $)")
    elif t == "Str" and EQ_LABEL_RE.fullmatch(n["c"]):
        if not LABEL_RE.match(n["c"][2:-1]):
            rep.err(rel, f"equation label {n['c']} does not match eq:lecNN:slug")
    elif t == "Image":
        rep.err(rel, "image files are forbidden in notes: figures only as ```tikz")


STATEMENT_KINDS = {"def", "ax", "thm", "lem", "prop", "cor", "eq"}
CITE_LABEL_RE = re.compile(r"^([a-z]+):lec(\d{2}):")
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


def _sentences(inlines: Any) -> list[tuple[bool, list[str]]]:
    """Split inlines into sentences; return (has `ниже`, cited labels) per sentence.

    Sentences end at a Str token ending in . ! ? so dots inside math (separate Math nodes) never split.
    """
    result: list[tuple[bool, list[str]]] = []
    below, cites = False, []
    for kind, val in _inline_tokens(inlines):
        if kind == "cite":
            cites.extend(val)
        elif kind == "str":
            below = below or "ниже" in val.lower()
            if SENTENCE_END_RE.search(val):
                result.append((below, cites))
                below, cites = False, []
    result.append((below, cites))
    return result


def check_forward_refs(rep: Report, rel: str, blocks: list[Node], lec_nn: str | None) -> None:
    """Forbid references to later lectures and, inside proofs, to statements defined further down."""
    pos: dict[str, int] = {}
    paras: list[tuple[int, bool, list[tuple[bool, list[str]]]]] = []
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
            elif t == "Str" and EQ_LABEL_RE.fullmatch(node["c"]):
                pos.setdefault(node["c"][2:-1], counter)
        for v in node.values():
            if isinstance(v, (list, dict)):
                visit(v, in_proof)
        if t in ("Para", "Plain"):
            # Recorded after the children: an equation label in the same paragraph counts as defined before.
            paras.append((counter, in_proof, _sentences(node["c"])))

    visit(blocks, False)
    for at, in_proof, sents in paras:
        for below, ids in sents:
            for label in ids:
                m = CITE_LABEL_RE.match(label)
                if not m:
                    continue
                if lec_nn and m.group(2) > lec_nn:
                    rep.err(
                        rel,
                        f"reference @{label} leads to a later lecture ({int(m.group(2))}): "
                        "write it in words without a link (context/markup.md §5)",
                    )
                elif (
                    in_proof
                    and not below
                    and m.group(1) in STATEMENT_KINDS
                    and m.group(2) == lec_nn
                    and pos.get(label, 0) > at
                ):
                    rep.err(
                        rel,
                        f"reference @{label} inside a proof points to a statement further down: "
                        "name it in the same sentence with the word `ниже` or reorder",
                    )


def lint_notes(path: Path, rel: str, cfg: dict[str, Any], labels: Labels, rep: Report) -> None:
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
    check_name_and_date(rep, rel, path, meta, cfg, course)
    _check_synced(rep, rel, meta)

    lecture = meta.get("lecture")
    lec_nn = f"{int(lecture):02d}" if isinstance(lecture, int) else None
    blocks = ast_of(path)["blocks"]
    sec = check_sections(rep, rel, blocks, cfg["courses"][course]["has_practice"])

    course_labels = labels.get(course, {})
    walk(blocks, lambda n: _check_node(rep, rel, n, course_labels, lec_nn))
    check_texts(rep, rel, blocks)
    check_forward_refs(rep, rel, blocks, lec_nn)
    if "Практика" in sec:
        check_practice(rep, rel, sec["Практика"])
