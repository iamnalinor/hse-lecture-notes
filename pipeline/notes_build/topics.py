"""Topics of the lectures: `content/program/topics.yaml`, named by `topic` in the front matter of a note.

The site build splits long course theory by them (`web/scripts/lecture-topics.ts`).
"""

from pathlib import Path

import yaml

FILE = Path(__file__).resolve().parents[2] / "content" / "program" / "topics.yaml"


def topic_ids(course: str) -> list[str]:
    """Ids of the topics of the course in order."""
    topics = yaml.safe_load(FILE.read_text(encoding="utf-8"))
    return [topic["id"] for topic in topics.get(course, [])]
