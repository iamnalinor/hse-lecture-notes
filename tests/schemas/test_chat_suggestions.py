"""The verdicts on question lists are shared with the site's build script (web/tests/scripts/bun/chat-suggestions.test.ts)."""

import json
from typing import TypedDict

import pytest

from schemas import check, registry


class ListCase(TypedDict):
    name: str
    questions: list[str]
    valid: bool


class PageIdCase(TypedDict):
    id: str
    name: str
    valid: bool


CASES = json.loads(
    (registry.ROOT / "web/tests/support/chat-suggestion-cases.json").read_text(encoding="utf-8")
)
LISTS: list[ListCase] = CASES["lists"]
PAGE_IDS: list[PageIdCase] = CASES["pageIds"]
THREE = ["q 1", "q 2", "q 3"]


@pytest.mark.parametrize("case", LISTS, ids=lambda case: case["name"])
def test_question_list(case: ListCase):
    errors = check.validate("chat-suggestions", {"questions": case["questions"]})
    assert (errors == []) is case["valid"], errors


@pytest.mark.parametrize("case", PAGE_IDS, ids=lambda case: case["name"])
def test_page_id(case: PageIdCase):
    errors = check.validate("chat-suggestions", {"course": THREE, "docs": {case["id"]: THREE}})
    assert (errors == []) is case["valid"], errors
