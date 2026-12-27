import datetime as dt
import itertools
from collections import Counter
from pathlib import Path

import yaml

from schemas import check as schema

from .course_names import NAMES

FILE = Path("program") / "curriculum-2026-y1.yaml"
MODULES = 4


class CurriculumError(Exception):
    pass


def load(path: Path) -> dict:
    try:
        data = schema.load_yaml(path.read_text(encoding="utf-8"))
    except yaml.YAMLError as e:
        raise CurriculumError(f"{path.name}: {e}") from e
    if not isinstance(data, dict):
        raise CurriculumError(f"{path.name}: expected a mapping")
    return data


def _repeated[T: (int, str)](values: list[T]) -> list[T]:
    return sorted(value for value, count in Counter(values).items() if count > 1)


def _check_discipline(d: dict, categories: set[str]) -> list[str]:
    where = f"discipline {d['id']!r}"
    errors = []
    if d["id"] not in NAMES:
        errors.append(f"{where}: no name in course-names.json")
    if d["category"] not in categories:
        errors.append(f"{where}: unknown category {d['category']!r}")
    if any(d["hours"][int(a) - 1] == 0 for a in d["attestations"]):
        errors.append(f"{where}: attestation in a module with no hours")
    return errors


def check_spans(data: dict) -> list[str]:
    """Dates of a schema-valid plan: every module once, in order, without overlaps, breaks inside study days.

    Dates of some modules may be missing: the site then falls back to plain hours.
    """
    spans = data["module_spans"]
    errors = [
        f"module_spans: module {s['module']}: need from ≤ study_to ≤ to"
        for s in spans
        if not s["from"] <= s["study_to"] <= s["to"]
    ]
    errors += [f"module_spans: module {m} is listed twice" for m in _repeated([s["module"] for s in spans])]
    # The site shows the spans in this order, so it has to be the order of the modules.
    errors += [
        f"module_spans: module {b['module']} comes after module {a['module']}"
        for a, b in itertools.pairwise(spans)
        if b["module"] <= a["module"]
    ]
    if errors:
        return errors
    for b in data.get("breaks", []):
        if not b["from"] <= b["to"]:
            errors.append(f"breaks: {b!r} — need from ≤ to")
        elif not any(s["from"] <= b["from"] and b["to"] <= s["study_to"] for s in spans):
            errors.append(f"breaks: {b!r} — outside module study days (from…study_to of one module)")
    errors += [
        f"module_spans: module {b['module']} must start after module {a['module']} ends"
        for a, b in itertools.pairwise(spans)
        if b["from"] <= a["to"]
    ]
    weeks = module_weeks(data)
    errors += [f"module_spans: module {module} has no study days" for module, n in weeks.items() if n <= 0]
    return errors


def module_weeks(data: dict) -> dict[int, float]:
    """Divide the inclusive teaching days, excluding breaks, by seven and round to one decimal."""
    break_days: set[dt.date] = set()
    for b in data.get("breaks", []):
        first, last = dt.date.fromisoformat(b["from"]), dt.date.fromisoformat(b["to"])
        break_days |= {first + dt.timedelta(days=i) for i in range((last - first).days + 1)}
    weeks = {}
    for s in data.get("module_spans", []):
        first, last = dt.date.fromisoformat(s["from"]), dt.date.fromisoformat(s["study_to"])
        days = {first + dt.timedelta(days=i) for i in range((last - first).days + 1)} - break_days
        weeks[s["module"]] = round(len(days) / 7, 1)
    return weeks


def _sum_hours(rows: list[dict]) -> list[int]:
    return [sum(r["hours"][m] for r in rows) for m in range(MODULES)]


def _check_totals(data: dict) -> list[str]:
    included = _sum_hours(data["disciplines"])
    counted = [e for e in data["excluded"] if e.get("in_plan_total")]
    total = [a + b for a, b in zip(included, _sum_hours(counted), strict=True)]
    if total != data["plan_totals"]:
        return [f"hours total {total} does not match the plan row {data['plan_totals']}"]
    return []


def validate(data: dict) -> list[str]:
    """Errors of the plan: its shape (curriculum.schema.json), then the rules across fields."""
    errors = schema.validate("curriculum", data)
    if errors:
        return errors
    cats = [c["id"] for c in data["categories"]]
    errors = [f"repeated category {i!r}" for i in _repeated(cats)]
    errors += [e for d in data["disciplines"] for e in _check_discipline(d, set(cats))]
    errors += [f"repeated id {i!r}" for i in _repeated([d["id"] for d in data["disciplines"]])]
    errors += check_spans(data)
    return errors or _check_totals(data)


def export(path: Path) -> dict:
    """Validate the source data and export the fields consumed by the study plan."""
    data = load(path)
    errors = validate(data)
    if errors:
        raise CurriculumError(f"{path.name}: " + "; ".join(errors))
    out = {k: data[k] for k in ("title", "categories")}
    out["disciplines"] = [{**d, **NAMES[d["id"]]} for d in data["disciplines"]]
    # The site compares weekly workloads across modules of different lengths.
    weeks = module_weeks(data)
    out["module_spans"] = [{**s, "weeks": weeks[s["module"]]} for s in data["module_spans"]]
    # The site uses excluded rows to show both credit totals.
    out["excluded"] = [
        {"name": x["name"], "credits": x.get("credits", 0), "in_plan_total": bool(x.get("in_plan_total"))}
        for x in data["excluded"]
    ]
    return out
