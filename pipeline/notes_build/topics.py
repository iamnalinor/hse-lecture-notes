"""Lecture topics for the linter and the theory parts in web/scripts/part-groups.ts."""

from pathlib import Path

import yaml

from notes_build.common import BuildError
from schemas import check

FILE = Path("program/topics.yaml")


def load(src: Path) -> dict[str, list[str]]:
    """Topic ids by course in source order. The id also names a Markdown file."""
    path = src / FILE
    try:
        data = check.load_yaml(path.read_text(encoding="utf-8"))
    except (OSError, yaml.YAMLError) as exc:
        raise BuildError(f"{path}: {exc}") from exc
    if errors := check.validate("topics", data):
        raise BuildError(f"{path}: {', '.join(errors)}")
    result = {}
    for course, topics in data.items():
        positions: dict[str, int] = {}
        for index, topic in enumerate(topics):
            key = topic["id"]
            if key in positions:
                raise BuildError(
                    f"{path}: duplicate topic {key} at {course}[{positions[key]}] and {course}[{index}]"
                )
            positions[key] = index
        result[course] = list(positions)
    return result
