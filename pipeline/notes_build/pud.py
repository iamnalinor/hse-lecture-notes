"""Course syllabi (ПУД): one hand-written `content/pud/<id>.yaml` per course, checked and exported for the site.

The format is described in `context/prompts/pud.md`. Weights are fractions (0.27); a weight shared by
parts (two ИДЗ averaged into one term) is split evenly unless the parts give their own weights, which must
add up to it. Totals above 1 are allowed: some formulas carry a bonus.
"""

import datetime as dt
import itertools
import re
from pathlib import Path
from typing import TypeIs

import yaml

DIR = Path("pud")
CARD_RE = re.compile(r"^https://www\.hse\.ru/\S+$")
YEAR = (dt.date(2026, 8, 1), dt.date(2027, 8, 31))
MODULES = range(1, 5)
STATUSES = ("обязательный", "по выбору")
GROUPS = ("nis",)
ID_RE = re.compile(r"^[a-z][a-z0-9-]*$")
EPS = 1e-9

TOP_KEYS = {
    "id": True,
    "title": True,
    "card": True,
    "status": True,
    "modules": True,
    "credits": True,
    "teachers": True,
    "group": False,
    "volume": False,
    "language": False,
    "format": False,
    "summary": False,
    "grading": False,
    "final": False,
    "rules": False,
    "sections": False,
}
STAGE_KEYS = {"modules": True, "elements": True, "notes": False}
ELEMENT_KEYS = {"name": True, "weight": True, "when": False, "date": False, "blocking": False, "parts": False}
PART_KEYS = {"name": True, "weight": False, "when": False, "date": False, "blocking": False}


class PudError(Exception):
    pass


def _keys(value: object, spec: dict[str, bool], where: str) -> list[str]:
    if not isinstance(value, dict):
        return [f"{where}: expected a mapping"]
    errors = [f"{where}: unknown key {k!r}" for k in value if k not in spec]
    errors += [f"{where}: missing {k!r}" for k, required in spec.items() if required and k not in value]
    return errors


def _text(value: object) -> bool:
    return isinstance(value, str) and value.strip() != ""


def _texts(value: object) -> bool:
    return isinstance(value, list) and all(_text(v) for v in value)


def _url(value: object) -> bool:
    return isinstance(value, str) and value.startswith("https://")


def _span(value: object) -> TypeIs[list[int]]:
    return (
        isinstance(value, list)
        and len(value) == 2
        and all(isinstance(m, int) and m in MODULES for m in value)
        and value[0] <= value[1]
    )


def _date(value: object) -> bool:
    if isinstance(value, dt.date):
        return True
    try:
        dt.date.fromisoformat(str(value))
    except ValueError:
        return False
    return re.fullmatch(r"\d{4}-\d{2}-\d{2}", str(value)) is not None


def _weight(value: object) -> bool:
    return isinstance(value, int | float) and not isinstance(value, bool) and 0 < value <= 1


def _check_item(item: dict, where: str) -> list[str]:
    errors = []
    if not _text(item.get("name")):
        errors.append(f"{where}: name must be a non-empty string")
    if "weight" in item and not _weight(item["weight"]):
        errors.append(f"{where}: weight must be a number in (0, 1]")
    if "when" in item and not _text(item["when"]):
        errors.append(f"{where}: when must be a non-empty string")
    if "date" in item and not _date(item["date"]):
        errors.append(f"{where}: date must be YYYY-MM-DD")
    elif "date" in item and not YEAR[0] <= dt.date.fromisoformat(str(item["date"])) <= YEAR[1]:
        errors.append(f"{where}: date {item['date']} is outside the academic year")
    if "blocking" in item and not isinstance(item["blocking"], bool):
        errors.append(f"{where}: blocking must be true or false")
    return errors


def _check_element(el: object, where: str) -> list[str]:
    errors = _keys(el, ELEMENT_KEYS, where)
    if not isinstance(el, dict):
        return errors
    where = f"{where} {el.get('name')!r}"
    errors += _check_item(el, where)
    parts = el.get("parts")
    if parts is None:
        return errors
    if not isinstance(parts, list) or len(parts) < 2:
        return [*errors, f"{where}: parts is a list of at least two"]
    for i, part in enumerate(parts, 1):
        errors += _keys(part, PART_KEYS, f"{where} part {i}")
        if isinstance(part, dict):
            errors += _check_item(part, f"{where} part {i}")
    given = [p.get("weight") for p in parts if isinstance(p, dict)]
    if any(w is not None for w in given):
        if any(w is None for w in given):
            errors.append(f"{where}: give weights to all parts or to none")
        elif _weight(el.get("weight")) and all(_weight(w) for w in given):
            total = round(sum(given), 6)
            if abs(total - el["weight"]) > EPS:
                errors.append(f"{where}: parts add up to {total:g}, not {el['weight']:g}")
    return errors


def _check_stage(stage: object, where: str) -> list[str]:
    errors = _keys(stage, STAGE_KEYS, where)
    if not isinstance(stage, dict):
        return errors
    if not _span(stage.get("modules")):
        errors.append(f"{where}: modules is [first, last] within 1–4")
    else:
        where = f"{where} (modules {stage['modules'][0]}–{stage['modules'][1]})"
    elements = stage.get("elements")
    if not isinstance(elements, list) or not elements:
        errors.append(f"{where}: elements is a non-empty list")
    else:
        for el in elements:
            errors += _check_element(el, where)
        names = [el.get("name") for el in elements if isinstance(el, dict)]
        errors += [
            f"{where}: element {n!r} is listed twice"
            for n in sorted({n for n in names if names.count(n) > 1})
        ]
        weights = [el.get("weight") for el in elements if isinstance(el, dict)]
        if all(_weight(w) for w in weights) and sum(weights) < 1 - EPS:
            errors.append(f"{where}: weights add up to {round(sum(weights), 6):g}, less than 1")
    if "notes" in stage and not _texts(stage["notes"]):
        errors.append(f"{where}: notes is a list of strings")
    return errors


def _check_named_list(value: object, key: str, item_keys: dict[str, bool], body: str) -> list[str]:
    if not isinstance(value, list):
        return [f"{key} is a list"]
    errors = []
    for i, item in enumerate(value, 1):
        errors += _keys(item, item_keys, f"{key} {i}")
        if isinstance(item, dict):
            if not _text(item.get("title")):
                errors.append(f"{key} {i}: title must be a non-empty string")
            if body in item and not (_texts(item[body]) if body == "items" else _text(item[body])):
                errors.append(f"{key} {i}: bad {body}")
    return errors


def _check_teachers(teachers: object) -> list[str]:
    if not isinstance(teachers, list):
        return ["teachers is a list"]
    errors = []
    for i, t in enumerate(teachers, 1):
        errors += _keys(t, {"name": True, "url": False}, f"teacher {i}")
        if isinstance(t, dict) and not _text(t.get("name")):
            errors.append(f"teacher {i}: name must be a non-empty string")
        if isinstance(t, dict) and "url" in t and not _url(t["url"]):
            errors.append(f"teacher {i}: url must start with https://")
    return errors


def _check_spans(data: dict) -> list[str]:
    """Stages go in order, do not overlap and stay within the modules of the course."""
    spans = [s["modules"] for s in data["grading"] if isinstance(s, dict) and _span(s.get("modules"))]
    errors = [
        f"grading: modules {b[0]}–{b[1]} overlap or precede {a[0]}–{a[1]}"
        for a, b in itertools.pairwise(spans)
        if b[0] <= a[1]
    ]
    course = data.get("modules")
    if _span(course):
        errors += [
            f"grading: modules {s[0]}–{s[1]} are outside the course modules {course[0]}–{course[1]}"
            for s in spans
            if s[0] < course[0] or s[1] > course[1]
        ]
    return errors


def validate(data: object, file_name: str) -> list[str]:
    errors = _keys(data, TOP_KEYS, "file")
    if not isinstance(data, dict):
        return errors
    pid = data.get("id")
    if not isinstance(pid, str) or not ID_RE.match(pid):
        errors.append("id: lowercase latin letters, digits and dashes")
    elif f"{pid}.yaml" != file_name:
        errors.append(f"id {pid!r} does not match the file name {file_name}")
    for key in ("title", "summary", "volume", "language", "format", "final"):
        if key in data and not _text(data[key]):
            errors.append(f"{key} must be a non-empty string")
    if not isinstance(data.get("card"), str) or not CARD_RE.match(data["card"]):
        errors.append("card: url of the course card on hse.ru (https://www.hse.ru/...)")
    if data.get("status") not in STATUSES:
        errors.append(f"status is one of {', '.join(STATUSES)}")
    if "group" in data and data["group"] not in GROUPS:
        errors.append(f"group is one of {', '.join(GROUPS)}")
    if not _span(data.get("modules")):
        errors.append("modules is [first, last] within 1–4")
    if (
        not isinstance(data.get("credits"), int)
        or isinstance(data.get("credits"), bool)
        or data["credits"] < 0
    ):
        errors.append("credits is a non-negative integer")
    errors += _check_teachers(data.get("teachers"))
    if "grading" in data:
        if not isinstance(data["grading"], list) or not data["grading"]:
            errors.append("grading is a non-empty list")
        else:
            for i, stage in enumerate(data["grading"], 1):
                errors += _check_stage(stage, f"grading {i}")
            errors += _check_spans(data)
    if "rules" in data:
        errors += _check_named_list(data["rules"], "rules", {"title": True, "items": True}, "items")
    if "sections" in data:
        errors += _check_named_list(data["sections"], "sections", {"title": True, "topics": False}, "topics")
    return errors


def _normalize(data: dict) -> dict:
    """Fill the weights of evenly split parts and turn dates into strings."""
    for stage in data.get("grading", []):
        for el in stage["elements"]:
            for item in [el, *el.get("parts", [])]:
                if "date" in item:
                    item["date"] = str(item["date"])
            parts = el.get("parts")
            if parts and "weight" not in parts[0]:
                for p in parts:
                    p["weight"] = round(el["weight"] / len(parts), 6)
    return data


def parse(text: str, file_name: str) -> dict:
    try:
        data = yaml.safe_load(text)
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
            "hasGrading": "grading" in p,
        }
        for p in pages
    ]
    return sorted(entries, key=lambda e: (e["modules"][0], e["title"].casefold()))
