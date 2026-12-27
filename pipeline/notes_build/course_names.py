"""The official and the short names of the disciplines, the only place they are written in.

`content/program/course-names.json` is keyed by the ids of the study plan. The site (`web/src/domain/courses.ts`)
and the Worker (`backend/src/grades/courses.ts`) import the same file.
"""

import json
from pathlib import Path
from typing import TypedDict


class CourseName(TypedDict):
    name: str
    short: str


FILE = Path(__file__).resolve().parents[2] / "content" / "program" / "course-names.json"
NAMES: dict[str, CourseName] = json.loads(FILE.read_text(encoding="utf-8"))
