"""Validate ticket banks and export the question data used by the site.

See context/markup.md for the YAML format and the rules shared by the linter and build.
"""

import json
import re
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import pypandoc
import yaml

BANK_SUFFIX = "-bank.yaml"
SLUG_RE = re.compile(r"^[a-z0-9][a-z0-9-]*$")
TOP_KEYS = {"about", "ticket", "questions"}
GENERATOR_SECTION = "generator"
TICKET_KEYS = {"kind", "title", "count", "points", "proofs"}
TEXT_KEYS = {"about", "text", "answer", "title"}
QUESTION_KEYS = {"id", "kind", "topic", "text", "refs", "answer"}
# A reference should fit on a question card, so a whole section is too broad.
NOT_AN_ANSWER = {"section"}
MARK_RE = re.compile(r"<!--BANK (\S+)-->")
END_MARK = "<!--BANK-END-->"
MIN_ONE_OF_OPTIONS = 2
SIMILAR_TICKETS_FACTOR = 3

Bank = dict[str, Any]


class BankError(Exception):
    pass


def bank_path(prep_md: Path) -> Path:
    """prep/calculus/colloq1.md → prep/calculus/colloq1-bank.yaml"""
    return prep_md.with_name(prep_md.stem + BANK_SUFFIX)


def _double_quoted_backslashes(text: str) -> list[str]:
    """Find double-quoted YAML strings where a backslash can be interpreted as an escape."""
    return [
        f"line {_start_mark(node).line + 1}"
        for node in _scalars(yaml.compose(text))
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


def _truncated_by_comment(text: str) -> list[str]:
    """Detect unquoted values that YAML would silently truncate at an inline comment."""
    bad = []

    def walk(node: yaml.Node) -> None:
        if isinstance(node, yaml.SequenceNode):
            for x in node.value:
                walk(x)
        elif isinstance(node, yaml.MappingNode):
            for k, v in node.value:
                if (
                    isinstance(k, yaml.ScalarNode)
                    and k.value in TEXT_KEYS
                    and isinstance(v, yaml.ScalarNode)
                    and v.style is None
                ):
                    end = _end_mark(v)
                    rest = text[end.index :].split("\n", 1)[0]
                    if rest.lstrip().startswith("#"):
                        bad.append(f"line {end.line + 1}")
                walk(v)

    walk(yaml.compose(text))
    return bad


def load(path: Path) -> Bank:
    text = path.read_text(encoding="utf-8")
    try:
        bad = _double_quoted_backslashes(text)
        cut = _truncated_by_comment(text)
        data = yaml.safe_load(text)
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
            "« #» in an unquoted string ("
            + ", ".join(cut)
            + "): YAML treats the rest of the line as a comment "
            "and cuts the text: put the string in '…' or write it as a >- block"
        )
    if not isinstance(data, dict):
        raise BankError("the bank must be a mapping with keys ticket and questions")
    return data


@dataclass
class Labels:
    notes: dict[str, dict[str, Any]]
    own: dict[str, str]  # id → type (section, remark, problem…)


def ticket_parts(ticket: list[Any]) -> tuple[list[tuple[str, Any]], list[str]]:
    """Yield ticket parts with their diagnostic locations, including every one_of alternative."""
    parts: list[tuple[str, Any]] = []
    errors: list[str] = []
    for i, entry in enumerate(ticket, 1):
        where = f"ticket[{i}]"
        if isinstance(entry, dict) and "one_of" in entry:
            options = entry["one_of"]
            if set(entry) != {"one_of"}:
                errors.append(f"{where}: an item with one_of must have no other keys")
            if not isinstance(options, list) or len(options) < MIN_ONE_OF_OPTIONS:
                errors.append(f"{where}: one_of is a list of two or more variants (each a list of items)")
                continue
            for j, option in enumerate(options, 1):
                if not isinstance(option, list) or not option:
                    errors.append(f"{where}.one_of[{j}]: a variant is a non-empty list of items")
                    continue
                parts += [(f"{where}.one_of[{j}][{k}]", part) for k, part in enumerate(option, 1)]
        else:
            parts.append((where, entry))
    return parts, errors


def _check_ticket_part(where: str, entry: Any, kinds: dict[str, int], errors: list[str]) -> None:
    if not isinstance(entry, dict):
        errors.append(f"{where}: need a mapping with kind, title, count, points")
        return
    errors.extend(f"{where}: unknown key {k!r}" for k in sorted(set(entry) - TICKET_KEYS))
    kind = entry.get("kind")
    if not isinstance(kind, str) or not SLUG_RE.match(kind):
        errors.append(f"{where}: kind is a latin slug (proof, definition…), not {kind!r}")
        return
    if kind in kinds:
        errors.append(f"{where}: kind {kind} is already in the ticket: increase count")
    count = entry.get("count")
    if type(count) is not int or count < 1:
        errors.append(f"{where}: count is an integer ≥ 1, not {count!r}")
        count = 0
    kinds[kind] = count
    if not isinstance(entry.get("title"), str) or not entry["title"].strip():
        errors.append(f"{where}: no title: it is how the item is named in the ticket")
    if "points" in entry and not isinstance(entry["points"], str):
        errors.append(f"{where}: points is a string («2 балла»), not {entry['points']!r}")
    if "proofs" in entry and not isinstance(entry["proofs"], bool):
        errors.append(f"{where}: proofs is true or false, not {entry['proofs']!r}")


def _check_question_answer(where: str, q: Bank, labels: Labels, errors: list[str]) -> None:
    answer = q.get("answer")
    if answer is not None and (not isinstance(answer, str) or not answer.strip()):
        errors.append(f"{where}: answer is a non-empty string")
    refs = q.get("refs", [])
    if not isinstance(refs, list) or not all(isinstance(r, str) for r in refs):
        errors.append(f"{where}: refs is a list of labels")
        refs = []
    if not refs and answer is None:
        errors.append(f"{where}: no answer: give refs (block labels) or answer")
    if len(set(refs)) != len(refs):
        errors.append(f"{where}: a label in refs is repeated")
    for ref in refs:
        kind_of = labels.own.get(ref) or (labels.notes.get(ref) or {}).get("type")
        if kind_of is None:
            errors.append(f"{where}: label {ref} is neither in the course notes nor on the page")
        elif kind_of in NOT_AN_ANSWER:
            errors.append(f"{where}: {ref} is a section; refs take blocks (definition, theorem, remark…)")


def _check_question(
    i: int, q: Any, exam: str, labels: Labels, kinds: dict[str, int], seen: set[str], errors: list[str]
) -> Bank | None:
    if not isinstance(q, dict):
        errors.append(f"questions[{i}]: need a mapping")
        return None
    qid = q.get("id")
    where = f"question {qid}" if isinstance(qid, str) else f"questions[{i}]"
    errors.extend(f"{where}: unknown key {k!r}" for k in sorted(set(q) - QUESTION_KEYS))
    if not isinstance(qid, str) or not SLUG_RE.match(qid):
        errors.append(f"{where}: id is a latin slug, not {qid!r}")
    elif qid in seen:
        errors.append(f"{where}: id is repeated")
    else:
        seen.add(qid)
    kind = q.get("kind")
    declared = kind in kinds
    if not declared:
        errors.append(f"{where}: kind {kind!r} is not declared in ticket ({', '.join(kinds)})")
    topic = q.get("topic")
    if not isinstance(topic, str) or labels.own.get(f"sec:{exam}:{topic}") != "section":
        errors.append(f"{where}: topic={topic!r} — no section {{#sec:{exam}:{topic}}} on the page")
    if not isinstance(q.get("text"), str) or not q["text"].strip():
        errors.append(f"{where}: no text")
    _check_question_answer(where, q, labels, errors)
    return q if declared else None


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


def check_schema(bank: Bank, exam: str, labels: Labels) -> tuple[list[str], list[str]]:
    """Return schema errors and warnings. Markdown snippets are validated separately."""
    errors: list[str] = []
    allowed = ", ".join(sorted(TOP_KEYS))
    errors.extend(f"unknown key {k!r} (allowed: {allowed})" for k in sorted(set(bank) - TOP_KEYS))
    if "about" in bank and (not isinstance(bank["about"], str) or not bank["about"].strip()):
        errors.append("about is a non-empty string: the generator caption on the site")
    ticket = bank.get("ticket")
    questions = bank.get("questions")
    if not isinstance(ticket, list) or not ticket:
        errors.append("ticket is a non-empty list of ticket items: kind, title, count, points")
        ticket = []
    if not isinstance(questions, list) or not questions:
        errors.append("questions is a non-empty list of questions")
        questions = []

    kinds: dict[str, int] = {}
    parts, part_errors = ticket_parts(ticket)
    errors += part_errors
    for where, entry in parts:
        _check_ticket_part(where, entry, kinds, errors)

    seen: set[str] = set()
    per_kind: dict[str, list[Bank]] = {k: [] for k in kinds}
    for i, q in enumerate(questions, 1):
        checked = _check_question(i, q, exam, labels, kinds, seen, errors)
        if checked is not None:
            per_kind[checked["kind"]].append(checked)
    coverage_errors, warnings = _check_coverage(kinds, per_kind)
    return errors + coverage_errors, warnings


def snippets_markdown(bank: Bank) -> str:
    parts = [
        f"::: {{#{q['id']}--{field}}}\n{q[field].strip()}\n:::\n"
        for q in bank.get("questions") or []
        if isinstance(q, dict) and isinstance(q.get("id"), str)
        for field in ("text", "answer")
        if isinstance(q.get(field), str)
    ]
    return "\n".join(parts)


def snippet_ast(markdown: str, fmt: str) -> dict[str, Any]:
    return json.loads(pypandoc.convert_text(markdown, "json", format=fmt, extra_args=["--quiet"]))


def check_snippets(ast: dict[str, Any]) -> list[str]:
    """Require one wrapper div per snippet. An inner fence can close the wrapper early."""
    return [
        "the question text did not parse into a separate block: stray ::: line in text or answer?"
        for b in ast["blocks"]
        if "--" not in (b["c"][0][0] if b["t"] == "Div" else "")
    ]


def snippets_marked(bank: Bank) -> str:
    parts = [
        f"<!--BANK {q['id']}:{field}-->\n\n{q[field].strip()}\n\n{END_MARK}\n"
        for q in bank["questions"]
        for field in ("text", "answer")
        if isinstance(q.get(field), str)
    ]
    return "\n".join(parts)


def split_rendered(page_html: str) -> dict[str, str]:
    """Extract rendered snippets keyed by question ID and field using the bank markers."""
    out = {}
    for m in MARK_RE.finditer(page_html):
        end = page_html.find(END_MARK, m.end())
        if end < 0:
            raise BankError(f"text {m.group(1)} did not close: stray ::: or an unclosed formula?")
        out[m.group(1)] = page_html[m.end() : end].strip()
    return out


def missing_proofs(bank: Bank, exam: str, has_proof: Callable[[str], bool]) -> list[str]:
    """Report questions whose ticket category requires a proof but whose answer lacks one.

    An explicit answer, a proof outline, a problem solution, or a lecture proof satisfies the requirement.
    """
    kinds = {t["kind"] for _, t in ticket_parts(bank["ticket"])[0] if t.get("proofs")}
    errors = []
    for q in bank["questions"]:
        if q["kind"] not in kinds or q.get("answer"):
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
    topics = {
        e["id"].removeprefix(f"sec:{exam}:"): e["title"]
        for e in own
        if e["type"] == "section" and e["id"].startswith(f"sec:{exam}:")
    }
    questions = [
        {
            "id": q["id"],
            "kind": q["kind"],
            "topic": q["topic"],
            "text": rendered.get(f"{q['id']}:text", ""),
            "answer": rendered.get(f"{q['id']}:answer", ""),
            "refs": [
                {"id": r, "doc": exam if r in own_ids else notes[r]["week_id"]} for r in q.get("refs") or []
            ],
        }
        for q in bank["questions"]
    ]
    used = {q["topic"] for q in questions}
    return {
        "about": " ".join(str(bank.get("about") or "").split()),
        "ticket": [
            {"one_of": [[_part(p) for p in option] for option in t["one_of"]]} if "one_of" in t else _part(t)
            for t in bank["ticket"]
        ],
        "topics": {k: v for k, v in topics.items() if k in used},
        "questions": questions,
    }
