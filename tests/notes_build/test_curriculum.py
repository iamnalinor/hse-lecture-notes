import json
from collections import Counter
from pathlib import Path

import pytest
import yaml

from notes_build import curriculum
from notes_build.common import CONTENT, discover
from tests.support import build, lint

PLAN = CONTENT / curriculum.FILE


def test_real_plan_matches_header():
    data = curriculum.load(PLAN)
    assert curriculum.validate(data) == []
    assert data["plan_totals"] == [211, 231, 336, 328]
    shown = [sum(d["hours"][m] for d in data["disciplines"]) for m in range(4)]
    assert shown == [183, 203, 290, 282]  # Excludes physical education and exams without credits.
    # The three-credit practicum has no contact hours and is listed separately.
    assert sum(d["credits"] for d in data["disciplines"]) == 57
    in_total = sum(x["credits"] for x in data["excluded"] if x["in_plan_total"])
    assert in_total == 3 and sum(x["credits"] for x in data["excluded"]) == 11
    assert 57 + in_total == 60


def test_real_plan_scope():
    data = curriculum.export(PLAN)
    names = {d["name"] for d in data["disciplines"]}
    assert not {n for n in names if "Физическая" in n or "Английский" in n or "экзамен" in n.lower()}
    assert sum(d["short"] == "НИС" for d in data["disciplines"]) == 1
    assert "practice" not in {d["id"] for d in data["disciplines"]}
    shorts = {d["id"]: d["short"] for d in data["disciplines"]}
    assert shorts["history"] == "История" and shorts["state"] == "ОРГ"
    assert shorts["intro-prog"] == "Введение в программирование"
    assert shorts["intro-se"] == "ВвПИ"


def test_lecture_counts_cover_the_written_notes():
    data = curriculum.load(PLAN)
    planned = {d["id"]: d["lectures"] for d in data["disciplines"] if "lectures" in d}
    written = Counter(
        (doc.course, max(s["module"] for s in data["module_spans"] if s["from"] <= str(doc.meta["date"])))
        for doc in discover(CONTENT)
        if doc.kind == "notes"
    )
    assert written
    # 0: the module is not planned yet, the site shows its dates instead of a count.
    short = {key: n for key, n in written.items() if 0 < planned[key[0]][key[1] - 1] < n}
    assert not short, "set `lectures` of the module in the study plan"


def test_lectures_fall_on_teaching_days():
    data = curriculum.load(PLAN)
    outside = [
        f"{doc.course}/{doc.week_id}"
        for doc in discover(CONTENT)
        if doc.kind == "notes"
        and not (
            any(s["from"] <= str(doc.meta["date"]) <= s["study_to"] for s in data["module_spans"])
            and not any(b["from"] <= str(doc.meta["date"]) <= b["to"] for b in data["breaks"])
        )
    ]
    assert outside == [], "the lecture is dated in a session or a break"


def put_plan(demo: Path, text: str | None = None) -> None:
    dst = demo / curriculum.FILE
    dst.parent.mkdir(exist_ok=True)
    dst.write_text(text if text is not None else PLAN.read_text(encoding="utf-8"), encoding="utf-8")


def test_build_writes_curriculum_json(demo_without_figures: Path):
    demo = demo_without_figures
    put_plan(demo)
    res = build(demo, "--no-pdf")
    assert res.returncode == 0, res.stderr
    out = json.loads((demo / "build" / "site-data" / "curriculum.json").read_text(encoding="utf-8"))
    assert set(out) == {"title", "categories", "module_spans", "disciplines", "excluded"}
    assert sum(x["credits"] for x in out["excluded"] if x["in_plan_total"]) == 3
    assert sum(x["credits"] for x in out["excluded"] if not x["in_plan_total"]) == 8
    assert [s["module"] for s in out["module_spans"]] == [1, 2, 3, 4]
    assert out["module_spans"][1] == {
        "module": 2,
        "from": "2026-11-01",
        "study_to": "2026-12-20",
        "to": "2026-12-30",
        "weeks": 7.1,
    }
    # Divide teaching days by seven, excluding the spring break.
    assert [s["weeks"] for s in out["module_spans"]] == [7.9, 7.1, 10.7, 10.6]
    assert "breaks" not in out
    assert [c["label"] for c in out["categories"]] == [
        "Математика",
        "Программирование",
        "Непрофильные дисциплины",
    ]


def test_build_without_plan_has_no_file(demo_without_figures: Path):
    demo = demo_without_figures
    res = build(demo, "--no-pdf")
    assert res.returncode == 0, res.stderr
    assert not (demo / "build" / "site-data" / "curriculum.json").exists()


@pytest.mark.parametrize(
    ("old", "new", "expected"),
    [
        (
            "hours: [28, 28, 44, 44], attestations: [2, 4], lectures",
            "hours: [29, 28, 44, 44], attestations: [2, 4], lectures",
            "does not match the plan row",
        ),
        (
            "category: math, credits: 8, hours: [28, 28, 44",
            "category: art, credits: 8, hours: [28, 28, 44",
            "unknown category",
        ),
        (
            "hours: [24, 0, 0, 0], attestations: [1]",
            "hours: [24, 0, 0], attestations: [1]",
            "disciplines[5].hours: [24, 0, 0] is too short",
        ),
        (
            "hours: [24, 0, 0, 0], attestations: [1]",
            "hours: [24, 0, 0, 0], attestations: [2]",
            "attestation in a module with no hours",
        ),
        ("lectures: [0, 7, 9, 0]", "lectures: [0, 7, 9]", "disciplines[3].lectures: [0, 7, 9] is too short"),
        ("id: calculus", "id: algebra", "repeated id"),
        ("id: calculus", "id: unknown-course", "no name in course-names.json"),
        ("- id: prog\n", "- id: math\n", "repeated category 'math'"),
        ("{ module: 2, from", "{ module: 1, from", "module 1 is listed twice"),
        ('from: "2026-11-01"', 'from: "2026-10-31"', "module 2 must start after module 1 ends"),
    ],
)
def test_curriculum_errors(demo: Path, old: str, new: str, expected: str):
    text = PLAN.read_text(encoding="utf-8")
    assert old in text
    put_plan(demo, text.replace(old, new, 1))
    res = build(demo, "--no-pdf")
    assert res.returncode != 0
    assert expected in res.stderr, res.stderr
    assert expected in lint(demo).stdout


def spans_data(**over) -> dict:
    return {
        "module_spans": [{"module": 1, "from": "2026-09-01", "study_to": "2026-09-14", "to": "2026-09-20"}],
        **over,
    }


def test_a_module_without_study_days_is_an_error():
    data = spans_data(breaks=[{"from": "2026-09-01", "to": "2026-09-14"}])
    assert curriculum.check_spans(data) == ["module_spans: module 1 has no study days"]


def test_modules_are_listed_in_their_order():
    first = {"module": 1, "from": "2026-09-01", "study_to": "2026-09-14", "to": "2026-09-20"}
    second = {"module": 2, "from": "2026-09-21", "study_to": "2026-10-04", "to": "2026-10-10"}
    assert curriculum.check_spans({"module_spans": [first, second]}) == []
    assert curriculum.check_spans({"module_spans": [second, first]}) == [
        "module_spans: module 1 comes after module 2"
    ]


def test_dates_of_some_modules_may_be_unknown():
    assert curriculum.check_spans(spans_data()) == []
    assert curriculum.check_spans({"module_spans": []}) == []


def test_weeks_count_teaching_days_minus_breaks():
    data = spans_data(breaks=[{"from": "2026-09-05", "to": "2026-09-07"}])
    assert curriculum.module_weeks(data) == {1: 1.6}  # (14 − 3) / 7 = 1.571
    assert curriculum.module_weeks(spans_data()) == {1: 2.0}


def test_weeks_ignore_break_days_outside_the_teaching_days():
    data = spans_data(breaks=[{"from": "2026-09-10", "to": "2026-09-30"}])
    assert curriculum.module_weeks(data) == {1: 1.3}


@pytest.mark.parametrize(
    ("spans", "breaks", "expected"),
    [
        ([{"module": 1, "from": "2026-09-01", "to": "2026-09-20"}], [], "study_to"),
        (
            [{"module": 1, "from": "2026-09-01", "study_to": "2026-08-31", "to": "2026-09-20"}],
            [],
            "from ≤ study_to ≤ to",
        ),
        (
            [{"module": 1, "from": "2026-09-01", "study_to": "2026-09-21", "to": "2026-09-20"}],
            [],
            "from ≤ study_to ≤ to",
        ),
        (
            [{"module": 1, "from": "2026-09-01", "study_to": "2026-09-14", "to": "2026-09-20"}],
            [{"from": "2026-09-08", "to": "2026-09-05"}],
            "breaks",
        ),
        (
            [{"module": 1, "from": "2026-09-01", "study_to": "2026-09-14", "to": "2026-09-20"}],
            [{"from": "2026-09-08"}],
            "breaks",
        ),
        (
            [{"module": 1, "from": "2026-09-01", "study_to": "2026-09-14", "to": "2026-09-20"}],
            [{"from": "2026-10-01", "to": "2026-10-02"}],
            "outside module study days",
        ),
        (
            [{"module": 1, "from": "2026-09-01", "study_to": "2026-09-14", "to": "2026-09-20"}],
            "no",
            "breaks: 'no' is not of type 'array'",
        ),
    ],
)
def test_span_and_break_errors(spans, breaks, expected):
    data = {**curriculum.load(PLAN), "module_spans": spans, "breaks": breaks}
    errors = curriculum.validate(data)
    assert any(expected in e for e in errors), errors


def test_real_plan_has_spring_break_in_module_4():
    data = curriculum.load(PLAN)
    assert data["breaks"] == [{"from": "2027-05-02", "to": "2027-05-08"}]
    assert [s["study_to"] for s in data["module_spans"]] == [
        "2026-10-25",
        "2026-12-20",
        "2027-03-24",
        "2027-06-20",
    ]


def test_yaml_is_plain_data():
    assert all(
        isinstance(s["from"], str) for s in yaml.safe_load(PLAN.read_text(encoding="utf-8"))["module_spans"]
    )


def test_integral_float_attestation_is_a_module_number():
    data = curriculum.load(PLAN)
    data["disciplines"][0]["attestations"] = [2.0, 4]
    assert curriculum.validate(data) == []
