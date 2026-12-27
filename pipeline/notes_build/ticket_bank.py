"""Validate ticket banks and export the question data used by the site.

See context/markup.md for the YAML format and the rules shared by the linter and build.
"""

import json
import re
from collections.abc import Callable, Iterator
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import pypandoc
import yaml

from schemas.check import load_yaml, validate

BANK_SUFFIX = "-bank.yaml"
GENERATOR_SECTION = "generator"
# The site mounts the download buttons of the cheat sheets here.
CHEATSHEETS_SECTION = "cheatsheets"
# `sec:<exam>:all-<kind>`: the site lists there every question of the kind with its answer.
LIST_PREFIX = "all-"
# The section around those lists: the site shows it as the second tab of the page.
THEORY_SECTION = "theory"
TEXT_KEYS = {"text", "answer", "solution", "title"}
# What `answer_from` takes from the other bank.
ANSWER_KEYS = ("answer", "solution", "refs")
# Question fields rendered as Markdown snippets.
SNIPPET_FIELDS = ("text", "answer", "solution")
# A reference should fit on a question card, so a whole section is too broad.
NOT_AN_ANSWER = {"section"}
END_MARK = "<!--BANK-END-->"
MARK_RE = re.compile(r"<!--BANK ([^\s<>]+)-->|" + END_MARK)
SIMILAR_TICKETS_FACTOR = 3

Bank = dict[str, Any]


class BankError(Exception):
    pass


def bank_path(prep_md: Path) -> Path:
    """prep/calculus/colloq1.md → prep/calculus/colloq1-bank.yaml"""
    return prep_md.with_name(prep_md.stem + BANK_SUFFIX)


def _double_quoted_backslashes(text: str, root: yaml.Node | None) -> list[str]:
    """Find double-quoted YAML strings where a backslash can be interpreted as an escape."""
    return [
        f"line {_start_mark(node).line + 1}"
        for node in _scalars(root)
        if node.style == '"' and "\\" in text[_start_mark(node).index : _end_mark(node).index]
    ]


def _start_mark(node: yaml.Node) -> yaml.Mark:
    # PyYAML types the mark as optional, but compose sets it on these nodes.
    assert node.start_mark is not None
    return node.start_mark


def _end_mark(node: yaml.Node) -> yaml.Mark:
    assert node.end_mark is not None
    return node.end_mark


def _scalars(node: yaml.Node | None) -> list[yaml.ScalarNode]:
    if node is None:
        return []
    if isinstance(node, yaml.ScalarNode):
        return [node]
    if isinstance(node, yaml.SequenceNode):
        return [s for x in node.value for s in _scalars(x)]
    if isinstance(node, yaml.MappingNode):
        return [s for k, v in node.value for s in _scalars(k) + _scalars(v)]
    return []


def _folded_paragraphs(root: yaml.Node | None) -> list[str]:
    """Find `>-` blocks with glued paragraphs: YAML folds one blank line into a line break, not a paragraph."""
    return [
        f"line {_start_mark(node).line + 1}"
        for node in _scalars(root)
        if node.style == ">" and re.search(r"(?<!\n)\n(?!\n)", node.value.strip())
    ]


def _truncated_by_comment(text: str, root: yaml.Node | None) -> list[str]:
    """Detect unquoted values that YAML would silently truncate at an inline comment."""
    bad = []

    def walk(node: yaml.Node, *, is_text: bool = False) -> None:
        if isinstance(node, yaml.SequenceNode):
            for x in node.value:
                walk(x)
        elif isinstance(node, yaml.MappingNode):
            for k, v in node.value:
                if (
                    isinstance(k, yaml.ScalarNode)
                    and (is_text or k.value in TEXT_KEYS)
                    and isinstance(v, yaml.ScalarNode)
                    and v.style is None
                ):
                    end = _end_mark(v)
                    rest = text[end.index :].split("\n", 1)[0]
                    if rest.lstrip().startswith("#"):
                        bad.append(f"line {end.line + 1}")
                # the values of `topics` are titles under arbitrary keys
                walk(v, is_text=isinstance(k, yaml.ScalarNode) and k.value == "topics")

    if root is not None:
        walk(root)
    return bad


def _with_shared_answers(bank: Bank, path: Path) -> Bank:
    """Put the answers that `answer_from` names into the bank, so that a text shared by two exams is written once."""
    questions = bank.get("questions")
    if not isinstance(questions, list):
        return bank
    others: dict[str, dict[str, Bank]] = {}

    def resolve(q: Any) -> Any:
        source = q.get("answer_from") if isinstance(q, dict) else None
        if not isinstance(source, str):
            return q
        if extra := [k for k in ANSWER_KEYS if k in q]:
            raise BankError(f"question {q.get('id')}: answer_from together with its own {', '.join(extra)}")
        exam, _, question = source.partition("/")
        if exam not in others:
            other = path.with_name(exam + BANK_SUFFIX)
            if other.name == path.name or not other.exists():
                raise BankError(
                    f"question {q.get('id')}: answer_from {source}: no bank {other.name} next to this one"
                )
            source_questions = _read(other).get("questions")
            if not isinstance(source_questions, list):
                raise BankError(f"{other.name}: questions must be a list")
            others[exam] = {
                x["id"]: x for x in source_questions if isinstance(x, dict) and isinstance(x.get("id"), str)
            }
        origin = others[exam].get(question)
        if origin is None or "answer_from" in origin:
            raise BankError(
                f"question {q.get('id')}: answer_from {source}: no such question with its own answer"
            )
        own = {k: v for k, v in q.items() if k != "answer_from"}
        return own | {k: origin[k] for k in ANSWER_KEYS if k in origin}

    return bank | {"questions": [resolve(q) for q in questions]}


def load(path: Path) -> Bank:
    """Read a bank with its shared answers in place; the shape is checked later, by `check`."""
    return _with_shared_answers(_read(path), path)


def _read(path: Path) -> Bank:
    text = path.read_text(encoding="utf-8")
    try:
        root = yaml.compose(text)
        bad = _double_quoted_backslashes(text, root)
        cut = _truncated_by_comment(text, root)
        folded = _folded_paragraphs(root)
        data = load_yaml(text)
    except yaml.YAMLError as e:
        hint = (
            " (backslash in double quotes: write the string without quotes or in '…')"
            if "escape" in str(e)
            else ""
        )
        raise BankError(f"not readable as YAML{hint}: {e}") from e
    if bad:
        raise BankError(
            "backslash in a double-quoted string (" + ", ".join(bad) + "): YAML turns "
            "\\n, \\v, \\t into control characters: write without quotes, in '…' or as a >- block"
        )
    if cut:
        raise BankError(
            "` #` in an unquoted string ("
            + ", ".join(cut)
            + "): YAML treats the rest of the line as a comment "
            "and cuts the text: put the string in '…' or write it as a >- block"
        )
    if folded:
        raise BankError(
            "several paragraphs in a >- block (" + ", ".join(folded) + "): YAML glues them together: use |-"
        )
    if not isinstance(data, dict):
        raise BankError("the bank must be a mapping with keys ticket and questions")
    return data


@dataclass
class Labels:
    notes: dict[str, dict[str, Any]]
    own: dict[str, str]  # id → type (section, remark, problem…)


def ticket_parts(ticket: list[Bank]) -> list[Bank]:
    """Ticket items of a schema-valid ticket, including every one_of alternative."""
    return [
        part
        for entry in ticket
        for part in ([p for option in entry["one_of"] for p in option] if "one_of" in entry else [entry])
    ]


def _check_refs(where: str, q: Bank, labels: Labels, errors: list[str]) -> None:
    for ref in q.get("refs", []):
        kind_of = labels.own.get(ref) or (labels.notes.get(ref) or {}).get("type")
        if kind_of is None:
            errors.append(f"{where}: label {ref} is neither in the course notes nor on the page")
        elif kind_of in NOT_AN_ANSWER:
            errors.append(f"{where}: {ref} is a section; refs take blocks (definition, theorem, remark…)")


def _check_topic(where: str, topic: str, exam: str, topics: Bank | None, labels: Labels) -> list[str]:
    if topics is not None:
        return [] if topic in topics else [f"{where}: topic={topic!r} is not declared in topics"]
    if labels.own.get(f"sec:{exam}:{topic}") != "section":
        return [f"{where}: topic={topic!r} — no section {{#sec:{exam}:{topic}}} on the page"]
    return []


def _check_question(
    q: Bank, exam: str, labels: Labels, parts: dict[str, Bank], topics: Bank | None, seen: set[str]
) -> list[str]:
    errors: list[str] = []
    where = f"question {q['id']}"
    if q["id"] in seen:
        errors.append(f"{where}: id is repeated")
    seen.add(q["id"])
    part = parts.get(q["kind"])
    if part is None:
        errors.append(f"{where}: kind {q['kind']!r} is not declared in ticket ({', '.join(parts)})")
    elif part.get("solutions") and "solution" not in q:
        errors.append(f"{where}: no solution, but kind {q['kind']} has solutions: true")
    errors += _check_topic(where, q["topic"], exam, topics, labels)
    if "solution" in q:
        errors += [
            f"{where}: {ref} is on this page, and refs next to solution link to lectures"
            for ref in q.get("refs", [])
            if ref in labels.own
        ]
    _check_refs(where, q, labels, errors)
    return errors


def _check_coverage(kinds: dict[str, int], per_kind: dict[str, list[Bank]]) -> tuple[list[str], list[str]]:
    errors: list[str] = []
    warnings: list[str] = []
    for kind, count in kinds.items():
        got = per_kind[kind]
        if len(got) < count:
            errors.append(f"{len(got)} questions of kind {kind}, but the ticket needs {count}")
            continue
        topics = {q.get("topic") for q in got}
        if len(topics) < count:
            warnings.append(
                f"questions of kind {kind} have only {len(topics)} topics for {count} in the ticket: topics will repeat"
            )
        if len(got) < SIMILAR_TICKETS_FACTOR * count:
            warnings.append(
                f"{len(got)} questions of kind {kind} for {count} in the ticket: tickets will look alike"
            )
    return errors, warnings


def _is_problem(q: Bank) -> bool:
    """A problem has a short result and a walkthrough; theory has one answer. The site tells them apart alike."""
    return "answer" in q and "solution" in q


def _check_answer_forms(per_kind: dict[str, list[Bank]]) -> list[str]:
    """A kind holds either problems or theory: a stray question is most likely one that lost a field."""
    errors = []
    for kind, questions in per_kind.items():
        problems = [q["id"] for q in questions if _is_problem(q)]
        theory = [q["id"] for q in questions if not _is_problem(q)]
        if problems and theory:
            errors.append(
                f"kind {kind} mixes questions with answer and solution ({', '.join(problems)}) "
                f"and questions without this pair ({', '.join(theory)})"
            )
    return errors


def _check_topic_groups(bank: Bank) -> list[str]:
    """Every topic is in exactly one group: the filter shows only what the groups hold."""
    if "topic_groups" not in bank:
        return []
    grouped = [topic for group in bank["topic_groups"] for topic in group["topics"]]
    topics = bank.get("topics") or {q["topic"]: q for q in bank["questions"]}
    return [
        *(f"topic_groups: {t} is not a topic of the bank" for t in dict.fromkeys(grouped) if t not in topics),
        *(f"topic_groups: {t} is in several groups" for t in dict.fromkeys(grouped) if grouped.count(t) > 1),
        *(f"topic_groups: topic {t} is in no group" for t in topics if t not in grouped),
    ]


def _check_lists(bank: Bank, per_kind: dict[str, list[Bank]]) -> list[str]:
    """The official lists hold exactly the theory of the bank: the generator never asks anything outside them."""
    errors = []
    for kind, lists in bank.get("lists", {}).items():
        if kind not in per_kind:
            errors.append(f"lists: kind {kind!r} is not declared in ticket")
            continue
        if any(_is_problem(q) for q in per_kind[kind]):
            errors.append(f"lists: {kind} holds problems, and only theory has official lists")
        listed = [i for part in lists for i in part["questions"]]
        known = [q["id"] for q in per_kind[kind]]
        errors += [f"lists: {kind} has no question {i}" for i in dict.fromkeys(listed) if i not in known]
        errors += [
            f"question {i}: not in the official lists of kind {kind}" for i in known if i not in listed
        ]
    return errors


def check(bank: Bank, exam: str, labels: Labels) -> tuple[list[str], list[str]]:
    """Return errors and warnings: the shape (ticket-bank.schema.json), then the rules across items and files.

    Markdown snippets are validated separately.
    """
    errors = validate("ticket-bank", bank)
    if errors:
        return errors, []
    parts: dict[str, Bank] = {}
    for part in ticket_parts(bank["ticket"]):
        if part["kind"] in parts:
            errors.append(f"ticket: kind {part['kind']} is already in the ticket: increase count")
        parts[part["kind"]] = part
    kinds = {kind: part["count"] for kind, part in parts.items()}
    seen: set[str] = set()
    per_kind: dict[str, list[Bank]] = {k: [] for k in kinds}
    for q in bank["questions"]:
        errors += _check_question(q, exam, labels, parts, bank.get("topics"), seen)
        if q["kind"] in kinds:
            per_kind[q["kind"]].append(q)
    coverage_errors, warnings = _check_coverage(kinds, per_kind)
    errors += _check_topic_groups(bank) + _check_lists(bank, per_kind) + _check_answer_forms(per_kind)
    return errors + coverage_errors, warnings


def snippets_markdown(bank: Bank) -> str:
    questions = bank.get("questions")
    parts = [
        f"::: {{#{q['id']}--{field}}}\n{q[field].strip()}\n:::\n"
        for q in (questions if isinstance(questions, list) else [])
        if isinstance(q, dict) and isinstance(q.get("id"), str)
        for field in SNIPPET_FIELDS
        if isinstance(q.get(field), str)
    ]
    # The linter comes here with a bank that failed its schema too: it reports the errors, not a traceback.
    topics = bank.get("topics")
    parts += [
        f"::: {{#topic-{slug}--title}}\n{title.strip()}\n:::\n"
        for slug, title in (topics.items() if isinstance(topics, dict) else ())
        if isinstance(title, str)
    ]
    return "\n".join(parts)


def snippet_ast(markdown: str, fmt: str) -> dict[str, Any]:
    return json.loads(pypandoc.convert_text(markdown, "json", format=fmt, extra_args=["--quiet"]))


def _nodes(node: Any) -> Iterator[dict[str, Any]]:
    if isinstance(node, list):
        for x in node:
            yield from _nodes(x)
    elif isinstance(node, dict):
        if "t" in node:
            yield node
        yield from _nodes(node.get("c"))


def _is_visible(node: dict[str, Any]) -> bool:
    match node:
        case {"t": "Str", "c": text}:
            return bool(text.strip())
        case {"t": "Math" | "Code" | "CodeBlock", "c": [_, text]}:
            return bool(text.strip())
    return False


def check_snippets(ast: dict[str, Any]) -> list[str]:
    """Require one wrapper div per snippet, with something to read in it and nothing raw.

    An inner fence can close the wrapper early. Raw HTML and LaTeX reach only one of the formats, and an HTML
    comment can also imitate the markers of `snippets_marked`.
    """
    errors = []
    for b in ast["blocks"]:
        name = b["c"][0][0] if b["t"] == "Div" else ""
        if "--" not in name:
            errors.append(
                "the question text did not parse into a separate block: stray ::: line in text or answer?"
            )
            continue
        where = name.replace("--", ": ")
        nodes = list(_nodes(b["c"][1]))
        errors += [
            f"{where}: raw {n['c'][0]} `{n['c'][1].strip()}` is not allowed"
            for n in nodes
            if n["t"] in ("RawInline", "RawBlock")
        ]
        if not any(_is_visible(n) for n in nodes):
            errors.append(f"{where}: nothing to read")
    return errors


def _snippets(bank: Bank) -> list[tuple[str, str]]:
    return [
        (f"{q['id']}:{field}", q[field].strip())
        for q in bank["questions"]
        for field in SNIPPET_FIELDS
        if isinstance(q.get(field), str)
    ]


def snippets_marked(bank: Bank) -> str:
    return "\n".join(f"<!--BANK {key}-->\n\n{text}\n\n{END_MARK}\n" for key, text in _snippets(bank))


def split_rendered(page_html: str, bank: Bank) -> dict[str, str]:
    """Extract rendered snippets keyed by question ID and field using the bank markers, exactly those of the bank."""
    out: dict[str, str] = {}
    remaining = {key for key, _ in _snippets(bank)}
    opened = None
    for marker in MARK_RE.finditer(page_html):
        key = marker.group(1)
        if key is not None:
            if opened is not None or key not in remaining:
                raise BankError(f"unexpected bank marker: {key}")
            opened = marker
            remaining.remove(key)
        elif opened is None:
            raise BankError(f"extra end mark; missing texts: {', '.join(sorted(remaining))}")
        else:
            text = page_html[opened.end() : marker.start()].strip()
            if not text:
                raise BankError(f"empty rendered text: {opened.group(1)}")
            out[opened.group(1)] = text
            opened = None
    if opened is not None:
        raise BankError(f"text {opened.group(1)} did not close: stray ::: or an unclosed formula?")
    if remaining:
        raise BankError(f"missing bank texts: {', '.join(sorted(remaining))}")
    return out


def theory_kinds(bank: Bank) -> list[str]:
    """Kinds learnt by heart: their questions have one answer, not a short result next to a walkthrough."""
    solved = {q["kind"] for q in bank["questions"] if _is_problem(q)}
    return [part["kind"] for part in ticket_parts(bank["ticket"]) if part["kind"] not in solved]


def missing_proofs(bank: Bank, exam: str, has_proof: Callable[[str], bool]) -> list[str]:
    """Report questions whose ticket category requires a proof but whose answer lacks one.

    An explicit answer, a proof outline, a problem solution, or a lecture proof satisfies the requirement.
    """
    kinds = {t["kind"] for t in ticket_parts(bank["ticket"]) if t.get("proofs")}
    errors = []
    for q in bank["questions"]:
        if q["kind"] not in kinds or q.get("answer") or q.get("solution"):
            continue
        refs = q.get("refs") or []
        if any(r.startswith((f"rem:{exam}:proof-", "prob:")) or has_proof(r) for r in refs):
            continue
        errors.append(
            f"question {q['id']}: the answer has no proof: put a ::: proof block right after it, "
            f"rem:{exam}:proof-… or your own answer"
        )
    return errors


def _part(t: Bank) -> Bank:
    return {
        "kind": t["kind"],
        "title": t["title"],
        "count": t["count"],
        "points": t.get("points", ""),
        "proofs": bool(t.get("proofs", False)),
        "joint": bool(t.get("joint", False)),
    }


def export(
    bank: Bank,
    exam: str,
    notes: dict[str, dict[str, Any]],
    own: list[dict[str, Any]],
    rendered: dict[str, str],
) -> Bank:
    """Export bank.json using the preparation page metadata and pre-rendered snippets."""
    own_ids = {e["id"] for e in own}
    own_topics = bank.get("topics")
    topics = own_topics or {
        e["id"].removeprefix(f"sec:{exam}:"): e["title"]
        for e in own
        if e["type"] == "section" and e["id"].startswith(f"sec:{exam}:")
    }
    questions = [
        {
            "id": q["id"],
            "kind": q["kind"],
            "topic": q["topic"],
            "text": rendered[f"{q['id']}:text"],
            "answer": rendered.get(f"{q['id']}:answer", ""),
            "solution": rendered.get(f"{q['id']}:solution", ""),
            "refs": [
                {"id": r, "doc": exam if r in own_ids else notes[r]["week_id"]} for r in q.get("refs") or []
            ],
        }
        for q in bank["questions"]
    ]
    used = {q["topic"] for q in questions}
    return {
        "ticket": [
            {"one_of": [[_part(p) for p in option] for option in t["one_of"]]} if "one_of" in t else _part(t)
            for t in bank["ticket"]
        ],
        "topics": {k: v for k, v in topics.items() if k in used},
        "topic_groups": bank.get("topic_groups", []),
        # Whether a topic is also a section of the page that a question can link to.
        "topic_sections": own_topics is None,
        "lists": bank.get("lists", {}),
        "questions": questions,
    }
