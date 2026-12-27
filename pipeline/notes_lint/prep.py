import datetime as dt
import re
from collections.abc import Iterator
from pathlib import Path
from typing import Any

from notes_build import prep_event, pud_text, ticket_bank
from notes_build.common import (
    MARKDOWN,
    PREP_FILES,
    PREP_IDS,
    BuildError,
    find_cheatsheets,
    prep_kind,
    read_front_matter,
)

from .common import (
    EQ_LABEL_RE,
    ISO_DATE_RE,
    PREFIX,
    Labels,
    Meta,
    Node,
    Report,
    ast_of,
    attribute_nodes,
    check_attribute_slashes,
    check_block_type,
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
    headings,
    is_h1,
    parse_day,
    text_of_block,
    walk,
)

PREP_LABEL_RE = re.compile(
    r"^(ex|rem|prob|fig|eq|sec):((?:kr|colloq|exam)\d+|quiz_[a-z0-9][a-z0-9_]*):[a-z0-9][a-z0-9-]*$"
)
TYPE_OF_PREFIX = {v: k for k, v in PREFIX.items()} | {"fig": "figure", "eq": "equation", "sec": "section"}
PREP_GONE = re.compile(r"(Вопросы для самопроверки|Самопроверка|Блиц)", re.IGNORECASE)
PREP_FIELDS = (
    "course",
    "title",
    "event",
    "date",
    "active_until",
    "highlight_from",
    "quiz_number",
    "quiz_topic",
    "archived",
    "pdf",
)
EVENT_NAME = {"colloq": "colloquium", "exam": "exam", "quiz": "quiz"}
EVENT_SECTION = {"colloq": "О коллоквиуме", "exam": "Об экзамене", "quiz": "О квизе"}


def _blank(value: object) -> bool:
    return value in (None, "")


def _event_days(rep: Report, rel: str, meta: Meta, kind: str, src: Path, course: str) -> Meta:
    """The front matter with the days of the syllabus, the only place where the day of an event is written."""
    if kind == "quiz":
        if "event" in meta:
            rep.err(
                rel, "a quiz has no work of its own in the syllabus: set date and active_until, not event"
            )
        return meta
    for k in ("date", "active_until"):
        if k in meta:
            rep.err(rel, f"{k} is for quizzes only: the days come from content/pud/{course}.yaml by event")
    days = {k: v for k, v in meta.items() if k not in ("date", "active_until")}
    if "event" not in meta:
        rep.err(rel, "front matter has no event: { semester: <number>, work: <name in the syllabus> }")
        return days
    try:
        event = prep_event.load(src, course, meta["event"])
    except prep_event.EventError as e:
        rep.err(rel, str(e))
        return days
    return days if event.first is None else {**days, "date": event.first, "active_until": event.last}


_DAYS = r"\d{1,2}(?:\s*[–-]\s*\d{1,2})?"
# A comma belongs to the days only before «и»: in «Контрольная 3, 20 ноября» it does not.
DAY_IN_TEXT = re.compile(
    rf"(?<![\w.,–-])(?P<days>(?:(?:{_DAYS}\s*,\s*)*{_DAYS}\s+(?:и|или|по)\s+)?{_DAYS})"
    rf"\s+(?P<name>{'|'.join(pud_text.MONTHS)})"
    r"(?:\s+(?P<year>\d{4}))?|\b(?P<numeric>\d{1,2}\.\d{1,2}\.\d{4})\b"
)
RETAKE = re.compile(r"пересдач[^.,;\n\d]*$", re.IGNORECASE)


def _days_of_event(text: str) -> Iterator[re.Match[str]]:
    """The days named in the text except those right after «пересдача»: the syllabus does not have them."""
    is_retake, end = False, 0
    for m in DAY_IN_TEXT.finditer(text):
        goes_on = is_retake and text[end : m.start()].strip() in ("и", "или")
        is_retake, end = goes_on or RETAKE.search(text[: m.start()]) is not None, m.end()
        if not is_retake:
            yield m


def _named_days(m: re.Match[str]) -> list[str]:
    """ISO days, without the year where the text does not give it."""
    if m["numeric"]:
        day, month, year = map(int, m["numeric"].split("."))
        return [f"{year}-{month:02}-{day:02}"]
    prefix = f"{m['year']}-" if m["year"] else ""
    month = pud_text.MONTHS.index(m["name"]) + 1
    return [f"{prefix}{month:02}-{int(day):02}" for day in re.findall(r"\d+", m["days"])]


def _check_days_in_text(rep: Report, rel: str, meta: Meta, blocks: list[Node]) -> None:
    """The last section says when the event is: every day named there is a day of the syllabus."""
    first, last = meta.get("date"), meta.get("active_until")
    starts = [i for i, b in enumerate(blocks) if is_h1(b)][-1:]
    text = "\n".join(text_of_block(b) for b in blocks[starts[0] if starts else 0 :])
    for m in _days_of_event(text):
        if not all(_is_within(day, first, last) for day in _named_days(m)):
            rep.err(rel, f"the last section names «{m[0]}», the syllabus says {_days(first, last)}")


def _is_within(day: str, first: object, last: object) -> bool:
    """`day` is YYYY-MM-DD, or MM-DD of any year: an event may run over the New Year."""
    if not isinstance(first, str) or not isinstance(last, str):
        return False
    try:
        start, end = dt.date.fromisoformat(first), dt.date.fromisoformat(last)
    except ValueError:
        return False
    candidates = (
        [day]
        if ISO_DATE_RE.fullmatch(day)
        else (f"{year:04}-{day}" for year in range(start.year, end.year + 1))
    )
    for candidate in candidates:
        try:
            date = dt.date.fromisoformat(candidate)
        except ValueError:
            continue
        if start <= date <= end:
            return True
    return False


def _days(first: object, last: object) -> str:
    if first is None:
        return "no day yet"
    return f"{first}" if first == last else f"{first} – {last}"


def _check_dates(rep: Report, rel: str, meta: Meta, event: str) -> None:
    days = {k: parse_day(rep, rel, meta, k) for k in ("date", "active_until", "highlight_from")}
    dates = {k: day for k, day in days.items() if day is not None}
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


def _check_flags(rep: Report, rel: str, meta: Meta) -> None:
    for k in ("archived", "pdf"):
        if k in meta and not isinstance(meta[k], bool):
            rep.err(rel, f"{k} must be a boolean")


def _own_labels(blocks: list[Node]) -> set[str]:
    """Labels that the filter registers: a block without a number is not a target of a reference."""
    own: set[str] = set()

    def collect(n: Node) -> None:
        if n["t"] in ("Div", "CodeBlock"):
            ident, classes, kv = n["c"][0]
            numbered = PREFIX.keys() & classes and "unnumbered" not in classes and "ref" not in dict(kv)
            if ident and (numbered if n["t"] == "Div" else "tikz" in classes):
                own.add(ident)
        elif n["t"] == "Header" and n["c"][1][0].startswith("sec:"):
            own.add(n["c"][1][0])
        elif n["t"] == "Str" and EQ_LABEL_RE.fullmatch(n["c"]):
            own.add(n["c"][2:-1])

    walk(blocks, collect)
    return own


class _PrepNodeChecker:
    def __init__(
        self,
        rep: Report,
        rel: str,
        exam: str,
        course_labels: dict[str, Any],
        own: set[str],
        pdf_only: set[int],
    ) -> None:
        self.pdf_only = pdf_only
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
            else:
                check_block_type(self.rep, self.rel, ref, classes, self.course_labels)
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
            check_tikz_code(self.rep, self.rel, n["c"][0][0], n["c"][1])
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
        elif t in ("RawInline", "RawBlock") and id(n) not in self.pdf_only:
            check_raw(self.rep, self.rel, n)
        elif t == "Image":
            self.rep.err(self.rel, "image files are forbidden: figures only as ```tikz")


def _generator_for_pdf(blocks: list[Node], exam: str) -> set[int]:
    """The LaTeX blocks that stand for the generator in the PDF (context/markup.md §11), by id()."""
    inside, found = False, set()
    for b in blocks:
        if b["t"] == "Header":
            inside = b["c"][1][0] == f"sec:{exam}:{ticket_bank.GENERATOR_SECTION}"
        elif inside and b["t"] == "RawBlock" and b["c"][0] == "latex":
            found.add(id(b))
    return found


def _check_outline(rep: Report, rel: str, meta: Meta, blocks: list[Node], exam: str) -> None:
    """The page scheme of context/prompts/prep.md: the generator opens the page (only the cheat sheets
    may precede it), the facts of the event close it."""
    kind = prep_kind(exam)
    h1 = [(text_of_block(b).strip(), b["c"][1][0]) for b in blocks if is_h1(b)]
    titles = [title for title, _ in h1]
    for title in titles + headings(blocks, 2):
        if PREP_GONE.match(title):
            rep.err(rel, f"the prep page has no section `{title}`: it is practiced by the variant generator")
    about = EVENT_SECTION.get(kind, "О контрольной")
    if kind == "quiz":
        if titles[:1] != [about]:
            rep.err(rel, f"the first section is `# {about}`")
        if "Задачи" not in titles:
            rep.err(rel, "no section `# Задачи`")
        return
    generator = f"sec:{exam}:{ticket_bank.GENERATOR_SECTION}"
    if h1[:1] == [("Чит-листы", f"sec:{exam}:{ticket_bank.CHEATSHEETS_SECTION}")]:
        h1 = h1[1:]
    if h1[:1] != [("Генератор вариантов", generator)]:
        rep.err(rel, f"the first section is the generator `# Генератор вариантов {{#{generator}}}`")
    if titles[-1:] != [about]:
        rep.err(rel, f"the last section is `# {about}`")
    if meta.get("pdf") is not False:
        rep.err(rel, "a page with the generator needs `pdf: false`: the PDF would have an empty section")


def _check_generator_has_bank(rep: Report, rel: str, path: Path, exam: str, own: set[str]) -> None:
    generator = f"sec:{exam}:{ticket_bank.GENERATOR_SECTION}"
    bank = ticket_bank.bank_path(path)
    if bank.exists() and generator not in own:
        rep.err(
            rel, f"the page has a ticket bank but no section {{#{generator}}}: nowhere to put the generator"
        )
    elif generator in own and not bank.exists():
        rep.err(rel, f"section {{#{generator}}} without bank {bank.name}: it will be empty on the site")


def _check_cheatsheets(rep: Report, rel: str, src: Path, course: str, exam: str, own: set[str]) -> None:
    """The buttons of the cheat sheets need their section, and the section needs the sheets."""
    section = f"sec:{exam}:{ticket_bank.CHEATSHEETS_SECTION}"
    try:
        sheets = find_cheatsheets(src, course, exam)
    except BuildError as e:
        rep.err(rel, str(e))
        return
    if sheets and section not in own:
        rep.err(rel, f"the test has cheat sheets but the page has no section `# Чит-листы {{#{section}}}`")
    elif section in own and not sheets:
        rep.err(rel, f"section {{#{section}}} without cheat sheets: it will have no buttons on the site")


def _check_question_lists(
    rep: Report, rel: str, exam: str, blocks: list[Node], bank: ticket_bank.Bank
) -> None:
    """Theory is a tab of its own: one section with a list of questions and answers for each of its kinds."""
    prefix = f"sec:{exam}:{ticket_bank.LIST_PREFIX}"
    tab = f"sec:{exam}:{ticket_bank.THEORY_SECTION}"
    parents: dict[str, str] = {}
    sections: list[str] = []
    for b in blocks:
        if b["t"] == "Header":
            ident = b["c"][1][0]
            if b["c"][0] == 1:
                sections.append(ident)
            if ident.startswith(prefix):
                parents[ident.removeprefix(prefix)] = sections[-1] if sections else ""
    listed = set(parents)
    theory = set(ticket_bank.theory_kinds(bank))
    if tab in sections and not theory:
        rep.err(rel, f"section {{#{tab}}}: the bank has no theory questions to list there")
    for kind in sorted(kind for kind, parent in parents.items() if parent != tab):
        rep.err(rel, f"section {{#{prefix}{kind}}} is outside the section {{#{tab}}}")
    for kind in sorted(theory - listed):
        rep.err(rel, f"no section {{#{prefix}{kind}}}: the list of all `{kind}` questions with answers")
    for kind in sorted(listed - theory):
        rep.err(rel, f"section {{#{prefix}{kind}}}: the bank has no kind `{kind}` with a single answer")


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
    check_fields(rep, rel, meta, PREP_FIELDS)
    _check_quiz_fields(rep, rel, meta, kind)
    _check_flags(rep, rel, meta)
    days = _event_days(rep, rel, meta, kind, src, course)
    _check_dates(rep, rel, days, EVENT_NAME.get(kind, "midterm"))

    check_attribute_slashes(rep, rel, path.read_text(encoding="utf-8"))
    blocks = ast_of(path)["blocks"]
    own = _own_labels(blocks)
    course_labels = labels.get(course, {})
    checker = _PrepNodeChecker(rep, rel, exam, course_labels, own, _generator_for_pdf(blocks, exam))
    walk(blocks, checker.check_node)
    for n in attribute_nodes(blocks):
        checker.check_node(n)
    check_texts(rep, rel, blocks)
    check_practice(rep, rel, blocks)
    bank = lint_bank(path, course, exam, labels, own, rep, src=src)
    if meta.get("archived") is not True:  # archived pages keep the scheme they were written by
        _check_outline(rep, rel, meta, blocks, exam)
        _check_cheatsheets(rep, rel, src, course, exam, own)
        if kind != "quiz":
            _check_days_in_text(rep, rel, days, blocks)
        if bank is not None:
            _check_question_lists(rep, rel, exam, blocks, bank)
    _check_generator_has_bank(rep, rel, path, exam, own)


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
) -> ticket_bank.Bank | None:
    """Return the bank, or None when it is missing or broken (the latter is reported)."""
    bank_file = ticket_bank.bank_path(path)
    if not bank_file.exists():
        return None
    rel = bank_file.relative_to(src).as_posix()
    try:
        bank = ticket_bank.load(bank_file)
    except ticket_bank.BankError as e:
        rep.err(rel, str(e))
        return None
    own_types = {i: TYPE_OF_PREFIX[i.split(":")[0]] for i in own if PREP_LABEL_RE.match(i)}
    course_labels = labels.get(course, {})
    errors, warnings = ticket_bank.check(bank, exam, ticket_bank.Labels(course_labels, own_types))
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
    return None if errors else bank
