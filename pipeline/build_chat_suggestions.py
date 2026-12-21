#!/usr/bin/env python3
"""Build the site's starter questions from content/chat-suggestions/*.yaml.

Run with --check to verify the generated JSON without writing it.
"""

import json
import sys
from collections.abc import Mapping
from pathlib import Path
from typing import TypedDict, cast

import yaml

ROOT = Path(__file__).resolve().parent.parent
SOURCE_DIR = "chat-suggestions"
OUTPUT_PATH = ROOT / "web" / "src" / "domain" / "chat" / "suggestions.json"
MIN_QUESTIONS = 3
MAX_LENGTH = 110
HOME_KEY = "@home"


class SuggestionsError(ValueError):
    pass


class _SuggestionSource(TypedDict, total=False):
    questions: object
    course: object
    docs: Mapping[object, object] | None


def _check_list(where: str, value: object) -> list[str]:
    if not isinstance(value, list) or not all(isinstance(q, str) for q in value):
        raise SuggestionsError(f"{where}: expected a list of strings")
    questions = [q.strip() for q in cast("list[str]", value)]
    if len(questions) < MIN_QUESTIONS:
        raise SuggestionsError(f"{where}: need at least {MIN_QUESTIONS} questions, found {len(questions)}")
    if len(set(questions)) != len(questions):
        raise SuggestionsError(f"{where}: questions repeat")
    for q in questions:
        if not q or len(q) > MAX_LENGTH:
            raise SuggestionsError(
                f"{where}: question is empty or longer than {MAX_LENGTH} characters: {q[:40]!r}"
            )
    return questions


def _doc_exists(root: Path, course: str, doc_id: str) -> bool:
    if course == "legal":
        return (root / "legal" / f"{doc_id}.md").is_file()
    if doc_id in ("theory", "program"):
        return (root / doc_id / f"{course}.md").is_file()
    return any((root / folder / course / f"{doc_id}.md").is_file() for folder in ("notes", "prep"))


def collect(root: Path = ROOT / "content") -> dict[str, list[str]]:
    """Return the configured question pools keyed by page ID."""
    source = root / SOURCE_DIR
    courses = {p.name for p in (root / "notes").iterdir() if p.is_dir()}
    result: dict[str, list[str]] = {}
    for path in sorted(source.glob("*.yaml")):
        data = cast("_SuggestionSource", yaml.safe_load(path.read_text(encoding="utf-8")) or {})
        if path.stem == "home":
            result[HOME_KEY] = _check_list(f"{path.name}: questions", data.get("questions"))
            continue
        course = path.stem
        if course != "legal" and course not in courses:
            raise SuggestionsError(f"{path.name}: no course notes/{course}/")
        result[course] = _check_list(f"{path.name}: course", data.get("course"))
        for doc_id, questions in (data.get("docs") or {}).items():
            if not _doc_exists(root, course, str(doc_id)):
                raise SuggestionsError(f"{path.name}: no page {doc_id}")
            result[f"{course}/{doc_id}"] = _check_list(f"{path.name}: {doc_id}", questions)
    if HOME_KEY not in result:
        raise SuggestionsError(f"no {SOURCE_DIR}/home.yaml")
    return result


def render(data: dict[str, list[str]]) -> str:
    return json.dumps(data, ensure_ascii=False, indent=2) + "\n"


def main(argv: list[str]) -> int:
    try:
        text = render(collect())
    except SuggestionsError as error:
        print(f"Error: {error}", file=sys.stderr)
        return 1
    if "--check" in argv:
        if not OUTPUT_PATH.is_file() or OUTPUT_PATH.read_text(encoding="utf-8") != text:
            print("suggestions.json is stale: uv run pipeline/build_chat_suggestions.py", file=sys.stderr)
            return 1
        print("suggestions.json is up to date")
        return 0
    OUTPUT_PATH.write_text(text, encoding="utf-8")
    print(f"Pages written: {text.count('\n  "')} → {OUTPUT_PATH.relative_to(ROOT)}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
