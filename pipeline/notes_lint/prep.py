import datetime as dt
import re
from pathlib import Path
from typing import Any

from notes_build import ticket_bank
from notes_build.common import MARKDOWN, PREP_FILES, PREP_IDS, prep_kind, read_front_matter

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
    headings,
    is_h1,
    text_of_block,
    walk,
)

PREP_LABEL_RE = re.compile(
    r"^(ex|rem|prob|fig|eq|sec):((?:kr|colloq|exam)\d+|quiz_[a-z0-9][a-z0-9_]*):[a-z0-9][a-z0-9-]*$"
)
TYPE_OF_PREFIX = {v: k for k, v in PREFIX.items()} | {"fig": "figure", "eq": "equation", "sec": "section"}
ISO_DATE_RE = re.compile(r"\d{4}-\d{2}-\d{2}")
PREP_GONE = re.compile(r"(Вопросы для самопроверки|Самопроверка|Блиц)", re.IGNORECASE)
EVENT_NAME = {"colloq": "colloquium", "exam": "exam", "quiz": "quiz"}
# Pages written before the ticket-list scheme of context/prompts/prep.md. Never add new pages here.
OLD_SCHEME_PAGES = frozenset({"prep/algebra/kr1.md", "prep/calculus/colloq1.md", "prep/calculus/kr1.md"})
OLD_SCHEME_SECTIONS = ("Что нужно знать", "Прототипы")
STATEMENTS = {"theorem", "lemma", "proposition", "corollary"}
FIRST_SECTION = {"colloq": "О коллоквиуме", "exam": "Об экзамене", "quiz": "О квизе"}


def _blank(value: object) -> bool:
    return value in (None, "")


def _parse_dates(rep: Report, rel: str, meta: Meta) -> dict[str, dt.date]:
    dates: dict[str, dt.date] = {}
    for k in ("date", "active_until", "highlight_from"):
        value = meta.get(k)
        if _blank(value):
            continue
        # The site compares dates lexicographically.
        if type(value) is dt.date:
            dates[k] = value
        elif isinstance(value, str) and ISO_DATE_RE.fullmatch(value):
            try:
                dates[k] = dt.date.fromisoformat(value)
            except ValueError:
                rep.err(rel, f"{k}={value!r}: no such date")
        else:
            rep.err(rel, f"{k}={value!r} is not in YYYY-MM-DD format")
    return dates


def _check_dates(rep: Report, rel: str, meta: Meta, event: str) -> None:
    dates = _parse_dates(rep, rel, meta)
    window = meta.get("date_is_window")
    if window is not None and not isinstance(window, bool):
        rep.err(rel, "date_is_window must be a boolean")
    if window is True and not {"date", "active_until"} <= dates.keys():
        rep.err(rel, "date_is_window requires date and active_until")
    if _blank(meta.get("date")):
        for k in ("active_until", "highlight_from"):
            if not _blank(meta.get(k)):
                rep.err(rel, f"{k} without date: inactive prep (no date) has no active days")
    if "date" in dates and "active_until" in dates and dates["active_until"] < dates["date"]:
        rep.err(rel, f"active_until={dates['active_until']} earlier than the {event} date {dates['date']}")
    last_day = dates.get("active_until") or dates.get("date")
    if "highlight_from" in dates and last_day is not None and dates["highlight_from"] > last_day:
        rep.err(
            rel,
            f"highlight_from={dates['highlight_from']} later than the last day of the {event} {last_day}"
            " (active_until, date by default)",
        )


def _check_quiz_fields(rep: Report, rel: str, meta: Meta, kind: str) -> None:
    if kind == "quiz" and _blank(meta.get("quiz_topic")):
        rep.err(rel, "front matter has no quiz_topic (the quiz topic: the site shows `Квиз 4 (<тема>)`)")
    elif kind != "quiz" and not _blank(meta.get("quiz_topic")):
        rep.err(rel, "quiz_topic is for quizzes only (prep/<course>/quiz_<slug>.md)")
    number = meta.get("quiz_number")
    if kind == "quiz":
        if type(number) is not int or number < 1:
            rep.err(
                rel,
                "quiz_number is a required integer > 0 (the quiz number from the planning table in context/courses/<course>.md)",
            )
    elif not _blank(number):
        rep.err(rel, "quiz_number is for quizzes only (prep/<course>/quiz_<slug>.md)")


def _own_labels(blocks: list[Node]) -> set[str]:
    own: set[str] = set()

    def collect(n: Node) -> None:
        if n["t"] in ("Div", "CodeBlock", "Header"):
            ident = n["c"][0][0] if n["t"] != "Header" else n["c"][1][0]
            if ident:
                own.add(ident)
        elif n["t"] == "Str" and EQ_LABEL_RE.fullmatch(n["c"]):
            own.add(n["c"][2:-1])

    walk(blocks, collect)
    return own


class _PrepNodeChecker:
    def __init__(
        self, rep: Report, rel: str, exam: str, course_labels: dict[str, Any], own: set[str]
    ) -> None:
        self.rep, self.rel, self.exam, self.course_labels = rep, rel, exam, course_labels
        self.known = {**course_labels, **dict.fromkeys(own, True)}

    def check_label(self, ident: str, kind: str | None = None) -> None:
        lm = PREP_LABEL_RE.match(ident)
        if not lm:
            self.rep.err(
                self.rel,
                f"label {ident} does not match type:{self.exam}:slug (type: ex, rem, prob, fig, eq, sec)",
            )
        elif lm.group(2) != self.exam:
            self.rep.err(self.rel, f"label {ident}: in {self.exam}.md labels look like type:{self.exam}:slug")
        elif kind and lm.group(1) != PREFIX.get(kind):
            self.rep.err(self.rel, f"label {ident}: the prefix for {kind} is {PREFIX.get(kind)}:")

    def check_block(self, n: Node) -> None:
        (ident, classes, kv), _ = n["c"]
        attrs = dict(kv)
        kinds = [c for c in classes if c in PREFIX]
        if not check_div_classes(self.rep, self.rel, classes):
            return
        ref = attrs.get("ref")
        if ref:
            if ref not in self.course_labels:
                self.rep.err(self.rel, f"ref={ref} not found in the course notes")
        elif kinds and kinds[0] not in ("example", "remark", "problem"):
            self.rep.err(
                self.rel,
                f"block {kinds[0]} without ref=: new definitions and theorems belong only in the notes",
            )
        elif kinds and ident:
            self.check_label(ident, kinds[0])
        check_tag(self.rep, self.rel, attrs.get("tag"))

    def check_node(self, n: Node) -> None:
        t = n["t"]
        if t == "Div":
            self.check_block(n)
        elif t == "CodeBlock" and "tikz" in n["c"][0][1]:
            if not dict(n["c"][0][2]).get("caption"):
                self.rep.err(self.rel, "the figure has no caption=")
            if n["c"][0][0]:
                self.check_label(n["c"][0][0])
        elif t == "Header":
            ident = n["c"][1][0]
            if ident.startswith("sec:"):
                self.check_label(ident)
        elif t == "Math":
            check_math(self.rep, self.rel, n["c"][1])
        elif t == "Cite":
            check_cite(self.rep, self.rel, n, self.known)
        elif t == "Str" and "$" in n["c"] and not n["c"].startswith("{#eq:"):
            check_stray_dollar(self.rep, self.rel, n["c"])
        elif t == "Str" and EQ_LABEL_RE.fullmatch(n["c"]):
            self.check_label(n["c"][2:-1])
        elif t == "Image":
            self.rep.err(self.rel, "image files are forbidden: figures only as ```tikz")


def _tickets(blocks: list[Node]) -> list[tuple[str, list[Node]]]:
    """Split section `# Билеты` into (title, blocks) for every `## ` ticket."""
    tickets: list[tuple[str, list[Node]]] = []
    in_tickets = False
    for b in blocks:
        if is_h1(b):
            in_tickets = text_of_block(b).strip() == "Билеты"
        elif in_tickets and b["t"] == "Header" and b["c"][0] == 2:
            tickets.append((text_of_block(b).strip(), []))
        elif in_tickets and tickets:
            tickets[-1][1].append(b)
    return tickets


def _check_ticket(rep: Report, rel: str, exam: str, title: str, blocks: list[Node]) -> None:
    has_statement = has_proof = False

    def visit(n: Node) -> None:
        nonlocal has_statement, has_proof
        if n["t"] == "Div":
            ident, classes, attrs = n["c"][0]
            has_statement |= bool(STATEMENTS.intersection(classes)) and "ref" in dict(attrs)
            has_proof |= ident.startswith(f"rem:{exam}:proof-")

    walk(blocks, visit)
    if not has_statement:
        rep.err(
            rel, f"ticket `{title}` has no statement: a theorem, lemma, proposition or corollary with ref="
        )
    if not has_proof:
        rep.err(rel, f"ticket `{title}` has no proof: a remark #rem:{exam}:proof-<slug>")


def _check_outline(rep: Report, rel: str, blocks: list[Node], exam: str, *, old_scheme: bool) -> None:
    kind = prep_kind(exam)
    h1, h2 = headings(blocks, 1), headings(blocks, 2)
    first = FIRST_SECTION.get(kind, "О контрольной")
    if not h1 or h1[0] != first:
        rep.err(rel, f"the first section is `# {first}`")
    for title in h1 + h2:
        if PREP_GONE.match(title):
            rep.err(rel, f"the prep page has no section `{title}`: it is practiced by the ticket generator")
    if old_scheme:
        return
    for title in OLD_SCHEME_SECTIONS:
        if title in h2:
            rep.err(rel, f"subsection `## {title}` belongs to the old scheme, see context/prompts/prep.md")
    if kind == "colloq" and "Билеты" not in h1:
        rep.err(rel, "no section `# Билеты`")
    elif kind == "exam" and "Билеты" not in h1 and "Задачи" not in h1:
        rep.err(rel, "neither section `# Билеты` nor section `# Задачи`")
    elif kind not in ("colloq", "exam") and "Задачи" not in h1:
        rep.err(rel, "no section `# Задачи`")
    tickets = _tickets(blocks)
    if "Билеты" in h1 and not tickets:
        rep.err(rel, "section `# Билеты` has no ticket at level `## `")
    for title, ticket in tickets:
        _check_ticket(rep, rel, exam, title, ticket)


def _check_generator_section(
    rep: Report, rel: str, path: Path, exam: str, blocks: list[Node], own: set[str]
) -> None:
    generator = f"sec:{exam}:{ticket_bank.GENERATOR_SECTION}"
    has_bank = ticket_bank.bank_path(path).exists()
    if has_bank and generator not in own:
        rep.err(
            rel, f"the page has a ticket bank but no section {{#{generator}}}: nowhere to put the generator"
        )
    elif has_bank:
        last_id = [b["c"][1][0] for b in blocks if is_h1(b)][-1]
        if last_id != generator:
            rep.warn(
                rel,
                f"section {{#{generator}}} is the last on the page; `Источники` and the rest go before it",
            )
    elif generator in own:
        rep.err(
            rel,
            f"section {{#{generator}}} without bank {ticket_bank.bank_path(path).name}: it will be empty on the site",
        )


def lint_prep(path: Path, rel: str, cfg: dict[str, Any], labels: Labels, rep: Report, *, src: Path) -> None:
    meta = read_front_matter(path)
    course, exam = path.parent.name, path.stem
    # An undated event still has a page, but stays out of date-based listings.
    for k in ("course", "title"):
        if _blank(meta.get(k)):
            rep.err(rel, f"front matter has no {k}")
    if meta.get("course") != course:
        rep.err(rel, f"course={meta.get('course')!r}, but the file is in prep/{course}/")
    if course not in cfg["courses"]:
        rep.err(rel, f"unknown course {course}")
        return
    if exam not in PREP_IDS:
        rep.err(rel, f"prep file name must be {PREP_FILES} (site routes)")
    kind = prep_kind(exam)
    _check_quiz_fields(rep, rel, meta, kind)
    _check_dates(rep, rel, meta, EVENT_NAME.get(kind, "midterm"))

    blocks = ast_of(path)["blocks"]
    own = _own_labels(blocks)
    course_labels = labels.get(course, {})
    walk(blocks, _PrepNodeChecker(rep, rel, exam, course_labels, own).check_node)
    check_texts(rep, rel, blocks)
    check_practice(rep, rel, blocks)
    old_scheme = path.relative_to(src).as_posix() in OLD_SCHEME_PAGES
    _check_outline(rep, rel, blocks, exam, old_scheme=old_scheme)
    lint_bank(path, course, exam, labels, own, rep, src=src)
    _check_generator_section(rep, rel, path, exam, blocks, own)


class NotesProofs:
    """Find lecture proofs using the same boundaries as the reader's extractBlock.

    A heading or the next numbered block ends the search.
    """

    def __init__(self, src: Path, course_labels: dict[str, Any]) -> None:
        self.src = src
        self.labels = course_labels
        self.asts: dict[str, list[Node]] = {}

    def has_proof(self, label: str) -> bool:
        entry = self.labels.get(label)
        if entry is None:
            return False
        file = entry["file"]
        if file not in self.asts:
            self.asts[file] = ast_of(self.src / file)["blocks"]
        return bool(proof_after(self.asts[file], label))


def proof_after(blocks: list[Node], label: str) -> bool | None:
    for i, b in enumerate(blocks):
        if b["t"] != "Div":
            continue
        (ident, _, _), content = b["c"]
        if ident == label:
            for nxt in blocks[i + 1 :]:
                if nxt["t"] == "Header":
                    return False
                if nxt["t"] == "Div":
                    classes = nxt["c"][0][1]
                    if "proof" in classes:
                        return True
                    if any(c in PREFIX for c in classes):
                        return False
            return False
        found = proof_after(content, label)
        if found is not None:
            return found
    return None


def _check_bank_snippet(rep: Report, where: str, snippet: Node, known: dict[str, Any]) -> None:
    def check_node(n: Node) -> None:
        t = n["t"]
        if t == "Math":
            check_math(rep, where, n["c"][1])
        elif t == "Cite":
            check_cite(rep, where, n, known)
        elif t == "Str" and "$" in n["c"]:
            check_stray_dollar(rep, where, n["c"])
        elif t in ("Header", "Div", "CodeBlock", "Image", "Table"):
            rep.err(where, f"{t} in the question text: only paragraphs, lists and formulas are allowed here")

    walk(snippet["c"][1], check_node)
    check_texts(rep, where, snippet["c"][1])


def lint_bank(
    path: Path, course: str, exam: str, labels: Labels, own: set[str], rep: Report, *, src: Path
) -> None:
    bank_file = ticket_bank.bank_path(path)
    if not bank_file.exists():
        return
    rel = bank_file.relative_to(src).as_posix()
    try:
        bank = ticket_bank.load(bank_file)
    except ticket_bank.BankError as e:
        rep.err(rel, str(e))
        return
    own_types = {i: TYPE_OF_PREFIX[i.split(":")[0]] for i in own if PREP_LABEL_RE.match(i)}
    course_labels = labels.get(course, {})
    errors, warnings = ticket_bank.check_schema(bank, exam, ticket_bank.Labels(course_labels, own_types))
    for e in errors:
        rep.err(rel, e)
    for w in warnings:
        rep.warn(rel, w)
    known = {**course_labels, **dict.fromkeys(own_types, True)}
    ast = ticket_bank.snippet_ast(ticket_bank.snippets_markdown(bank), MARKDOWN)
    for e in ticket_bank.check_snippets(ast):
        rep.err(rel, e)
    if not errors:
        for e in ticket_bank.missing_proofs(bank, exam, NotesProofs(src, course_labels).has_proof):
            rep.err(rel, e)
    for snippet in ast["blocks"]:
        if snippet["t"] == "Div":
            where = f"{rel} ({snippet['c'][0][0].replace('--', ': ')})"
            _check_bank_snippet(rep, where, snippet, known)
