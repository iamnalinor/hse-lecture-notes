"""Course syllabi (ПУД): one hand-written `content/pud/<id>.yaml` per course, checked and exported for the site.

The shape of a file is in `pipeline/schemas/pud.schema.json`; the format and writing rules are in
`context/prompts/pud.md`. This module adds the rules that relate several fields. Weights are fractions
(0.27); parts (two ИДЗ averaged into one term) weigh the same. Totals above 1 are allowed: some formulas carry
a bonus.
"""

import itertools
import re
from collections.abc import Iterator
from pathlib import Path

import yaml

from schemas import check

from .course_names import NAMES

DIR = Path("pud")
SCHEMA = "pud"
THRESHOLD = 0.35
EPS = 1e-9
EXAM = "Экзамен"  # also the name of `optional_exam`
# Works that many courses have are named alike everywhere; a number and a module may follow: «КР-1», «Quiz 1»,
# «Семинары (модуль 2)». Only an abbreviation takes its number with a hyphen.
STANDARD_NAME = re.compile(
    r"((КР|ДЗ|ИДЗ|СР|ЛР)(-\d+)?"
    r"|(Quiz|Коллоквиум|Семинары|Активность на семинарах|Smart LMS|Проект|Экзамен)( \d+)?)"
    r"( \(модуль [1-4]\))?"
)


class PudError(Exception):
    pass


def _check_name(el: dict, where: str) -> list[str]:
    if STANDARD_NAME.fullmatch(el["name"]):
        return [f"{where}: {el['name']!r} is a standard name, drop custom"] if el.get("custom") else []
    return [] if el.get("custom") else [f"{where}: {el['name']!r} is not a standard name, add custom: true"]


def _check_when(el: dict, where: str) -> list[str]:
    if "when" in el or all("when" in part for part in el.get("parts", [{}])):
        return []
    return [f"{where}: {el['name']!r} needs when, on itself or on every part"]


def _check_stage(stage: dict, where: str) -> list[str]:
    elements = stage["elements"]
    errors = [e for el in elements for e in [*_check_name(el, where), *_check_when(el, where)]]
    errors += _check_times(stage, where)
    names = [el["name"] for el in elements] + ([EXAM] if "optional_exam" in stage else [])
    # The calculator keys its fields like this (`markKey` in `web/src/domain/pud-calculator.ts`).
    names += [f"{el['name']}/{part['name']}" for el in elements for part in el.get("parts", [])]
    errors += [
        f"{where}: element {n!r} is listed twice" for n in sorted({n for n in names if names.count(n) > 1})
    ]
    total = sum(el["weight"] for el in elements)
    if total < 1 - EPS:
        errors.append(f"{where}: weights add up to {round(total, 6):g}, less than 1")
    if "optional_exam" in stage and total > 1 + EPS:
        errors.append(f"{where}: weights of the accumulated grade add up to {round(total, 6):g}, not 1")
    return errors


def dated_works(stage: dict) -> Iterator[dict]:
    """Everything in a stage that may have a time of its own: works, their parts, the optional exam."""
    for el in stage["elements"]:
        yield el
        yield from el.get("parts", [])
    if "optional_exam" in stage:
        yield stage["optional_exam"]


def work_times(stage: dict) -> Iterator[tuple[str, dict]]:
    """Every work of a stage with its time; a part without a time of its own goes with the whole work."""
    for el in stage["elements"]:
        if "when" in el:
            yield el["name"], el["when"]
        for part in el.get("parts", []):
            yield part["name"], part.get("when") or el["when"]
    if "optional_exam" in stage:
        yield EXAM, stage["optional_exam"]["when"]


def _check_times(stage: dict, where: str) -> list[str]:
    spans = [
        span
        for work in dated_works(stage)
        for key in ("modules", "dates")
        if (span := work.get("when", {}).get(key)) is not None
    ]
    return [f"{where}: when {a}–{b} goes backwards" for a, b in spans if a > b]


def _check_spans(data: dict) -> list[str]:
    """Spans go forward, stages go in order without overlaps and stay within the modules of the course."""
    course = data["modules"]
    spans = [s["modules"] for s in data.get("grading", [])]
    errors = [f"modules {a}–{b}: the first module goes after the last" for a, b in [course, *spans] if a > b]
    errors += [
        f"grading: modules {b[0]}–{b[1]} overlap or precede {a[0]}–{a[1]}"
        for a, b in itertools.pairwise(spans)
        if b[0] <= a[1]
    ]
    errors += [
        f"grading: modules {s[0]}–{s[1]} are outside the course modules {course[0]}–{course[1]}"
        for s in spans
        if s[0] < course[0] or s[1] > course[1]
    ]
    return errors


def validate(data: object, file_name: str) -> list[str]:
    errors = check.validate(SCHEMA, data)
    if errors or not isinstance(data, dict):
        return errors
    if f"{data['id']}.yaml" != file_name:
        errors.append(f"id {data['id']!r} does not match the file name {file_name}")
    official = NAMES.get(data["id"])
    if official and data["title"] != official["name"]:
        errors.append(f"title {data['title']!r} is not {official['name']!r} of course-names.json")
    errors += _check_spans(data)
    for stage in data.get("grading", []):
        errors += _check_stage(stage, f"grading (modules {stage['modules'][0]}–{stage['modules'][1]})")
    if "final" in data and len(data.get("grading", [])) < 2:
        errors.append("final: the course has one grade, nothing to combine")
    if "final" not in data and len(data.get("grading", [])) > 1:
        errors.append("final: say how the course grade follows from several stages")
    return errors


def _normalize(data: dict) -> dict:
    """Fill the default blocking threshold, put lecturers first."""
    data["teachers"].sort(key=lambda teacher: not teacher.get("lecturer", False))
    for stage in data.get("grading", []):
        for el in stage["elements"]:
            if el.get("blocking"):
                el.setdefault("threshold", THRESHOLD)
    return data


def parse(text: str, file_name: str) -> dict:
    try:
        data = check.load_yaml(text)
    except yaml.YAMLError as e:
        raise PudError(f"{file_name}: {e}") from e
    errors = validate(data, file_name)
    if errors:
        raise PudError("; ".join(errors))
    return _normalize(data)


def load(path: Path) -> dict:
    try:
        return parse(path.read_text(encoding="utf-8"), path.name)
    except PudError as e:
        raise PudError(f"{DIR.as_posix()}/{path.name}: {e}") from e


def load_all(src: Path) -> list[dict]:
    return [load(p) for p in sorted((src / DIR).glob("*.yaml"))]


def index_entries(pages: list[dict]) -> list[dict]:
    """The list of the documents section: by the module the course starts in, then by title."""
    entries = [
        {
            "id": p["id"],
            "title": p["title"],
            "modules": p["modules"],
            "credits": p["credits"],
            "status": p["status"],
            **({"group": p["group"]} if "group" in p else {}),
            **({"summary": p["summary"]} if "summary" in p else {}),
            **({"hours": int(m.group())} if (m := re.match(r"\d+", p.get("volume", ""))) else {}),
            "hasGrading": "grading" in p,
        }
        for p in pages
    ]
    return sorted(entries, key=lambda e: (e["modules"][0], e["title"].casefold()))
