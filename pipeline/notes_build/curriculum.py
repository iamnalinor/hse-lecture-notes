import datetime as dt
import re
from pathlib import Path

import yaml

FILE = Path("program") / "curriculum-2026-y1.yaml"
MODULES = 4
DISCIPLINE_KEYS = {
    "id",
    "name",
    "short",
    "category",
    "credits",
    "hours",
    "attestations",
    "lectures",
    "variants",
}
DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")


class CurriculumError(Exception):
    pass


def load(path: Path) -> dict:
    try:
        data = yaml.safe_load(path.read_text(encoding="utf-8"))
    except yaml.YAMLError as e:
        raise CurriculumError(f"{path.name}: {e}") from e
    if not isinstance(data, dict):
        raise CurriculumError(f"{path.name}: expected a mapping")
    return data


def _per_module(value: object, where: str, what: str = "hours") -> list[str]:
    ok = (
        isinstance(value, list)
        and len(value) == MODULES
        and all(isinstance(h, int) and not isinstance(h, bool) and h >= 0 for h in value)
    )
    return [] if ok else [f"{where}: {what} are {MODULES} non-negative integers"]


def _check_discipline(d: object, categories: set[str]) -> list[str]:
    if not isinstance(d, dict):
        return ["discipline is not a mapping"]
    where = f"discipline {d.get('id')!r}"
    errors = [f"{where}: extra key {k!r}" for k in sorted(set(d) - DISCIPLINE_KEYS)]
    errors += [
        f"{where}: {key} must be a non-empty string"
        for key in ("id", "name", "short")
        if not isinstance(d.get(key), str) or not d[key]
    ]
    if d.get("category") not in categories:
        errors.append(f"{where}: unknown category {d.get('category')!r}")
    if not isinstance(d.get("credits"), int) or d["credits"] <= 0:
        errors.append(f"{where}: credits is a positive integer")
    errors += _per_module(d.get("hours"), where)
    if "lectures" in d:
        errors += _per_module(d["lectures"], where, "lectures")
    att = d.get("attestations")
    if not isinstance(att, list) or not all(a in range(1, MODULES + 1) for a in att):
        errors.append(f"{where}: attestations is a list of modules 1–{MODULES}")
    elif isinstance(d.get("hours"), list) and any(d["hours"][a - 1] == 0 for a in att):
        errors.append(f"{where}: attestation in a module with no hours")
    return errors


def _is_date(value: object) -> bool:
    return isinstance(value, str) and DATE_RE.match(value) is not None


def check_spans(data: dict) -> list[str]:
    spans = data.get("module_spans", [])
    if not isinstance(spans, list):
        return ["module_spans is a list"]
    errors = []
    for s in spans:
        ok = (
            isinstance(s, dict)
            and s.get("module") in range(1, MODULES + 1)
            and all(_is_date(s.get(k)) for k in ("from", "study_to", "to"))
        )
        if not ok:
            errors.append(
                f"module_spans: {s!r} — need module 1–{MODULES} and dates from, study_to, to (YYYY-MM-DD)"
            )
        elif not s["from"] <= s["study_to"] <= s["to"]:
            errors.append(f"module_spans: module {s['module']}: need from ≤ study_to ≤ to")
    if errors:
        return errors
    breaks = data.get("breaks", [])
    if not isinstance(breaks, list):
        return ["breaks is a list of {from, to}"]
    for b in breaks:
        if not (
            isinstance(b, dict) and _is_date(b.get("from")) and _is_date(b.get("to")) and b["from"] <= b["to"]
        ):
            errors.append(f"breaks: {b!r} — need dates from ≤ to (YYYY-MM-DD)")
        elif not any(s["from"] <= b["from"] and b["to"] <= s["study_to"] for s in spans):
            errors.append(f"breaks: {b!r} — outside module study days (from…study_to of one module)")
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
    cats = data.get("categories")
    if not isinstance(cats, list) or not all(
        isinstance(c, dict) and {"id", "label", "name"} <= set(c) for c in cats
    ):
        return ["categories is a list of {id, label, name}"]
    discs = data.get("disciplines")
    if not isinstance(discs, list) or not discs:
        return ["disciplines is a non-empty list"]
    errors = [e for d in discs for e in _check_discipline(d, {c["id"] for c in cats})]
    ids = [d.get("id") for d in discs if isinstance(d, dict)]
    errors += [f"repeated id {i!r}" for i in sorted({i for i in ids if ids.count(i) > 1})]
    excluded = data.get("excluded")
    if not isinstance(excluded, list):
        errors.append("excluded is a list")
    else:
        errors += [
            e
            for x in excluded
            for e in _per_module(x.get("hours") if isinstance(x, dict) else None, "excluded")
        ]
    errors += _per_module(data.get("plan_totals"), "plan_totals") + check_spans(data)
    return errors or _check_totals(data)


def export(path: Path) -> dict:
    """Validate the source data and export the fields consumed by the study plan."""
    data = load(path)
    errors = validate(data)
    if errors:
        raise CurriculumError(f"{path.name}: " + "; ".join(errors))
    keys = ("title", "categories", "disciplines")
    out = {k: data.get(k, []) for k in keys}
    # The site compares weekly workloads across modules of different lengths.
    weeks = module_weeks(data)
    out["module_spans"] = [{**s, "weeks": weeks[s["module"]]} for s in data.get("module_spans", [])]
    # The site uses excluded rows to show both credit totals.
    out["excluded"] = [
        {"name": x["name"], "credits": x.get("credits", 0), "in_plan_total": bool(x.get("in_plan_total"))}
        for x in data["excluded"]
    ]
    return out
