import json
from pathlib import Path

import pytest

from notes_build import pud
from notes_build.common import CONTENT
from tests.support import build, lint

MINIMAL = """\
id: algebra
title: Алгебра
card: https://www.hse.ru/ba/se/courses/1163594066.html
status: обязательный
modules: [1, 4]
credits: 8
teachers:
  - { name: Михайлец Екатерина Викторовна, url: "https://www.hse.ru/org/persons/229698931" }
grading:
  - modules: [1, 2]
    elements:
      - { name: КР-1, weight: 0.27, when: модуль 1 }
      - name: ИДЗ
        weight: 0.12
        parts:
          - { name: ИДЗ-1, when: модуль 1 }
          - { name: ИДЗ-2, date: 2026-12-25 }
      - { name: Экзамен, weight: 0.61, blocking: true }
"""


def load_text(text: str) -> dict:
    return pud.parse(text, "algebra.yaml")


def errors_of(text: str) -> list[str]:
    try:
        load_text(text)
    except pud.PudError as e:
        return str(e).split("; ")
    return []


def test_parts_split_weight_evenly():
    data = load_text(MINIMAL)
    idz = data["grading"][0]["elements"][1]
    assert [p["weight"] for p in idz["parts"]] == [0.06, 0.06]
    assert idz["parts"][1]["date"] == "2026-12-25"


def test_explicit_part_weights_must_add_up():
    text = MINIMAL.replace("- { name: ИДЗ-1, when: модуль 1 }", "- { name: ИДЗ-1, weight: 0.1 }").replace(
        "- { name: ИДЗ-2, date: 2026-12-25 }", "- { name: ИДЗ-2, weight: 0.1 }"
    )
    assert any("parts add up to 0.2, not 0.12" in e for e in errors_of(text))


def test_blocking_threshold_defaults_to_35_percent():
    elements = load_text(MINIMAL)["grading"][0]["elements"]
    assert elements[2]["threshold"] == 0.35
    assert "threshold" not in elements[0]
    text = MINIMAL.replace("blocking: true }", "blocking: true, threshold: 0.4 }")
    assert load_text(text)["grading"][0]["elements"][2]["threshold"] == 0.4


def test_weights_above_one_are_allowed():
    assert errors_of(MINIMAL.replace("weight: 0.61", "weight: 0.71")) == []


@pytest.mark.parametrize(
    ("change", "message"),
    [
        (("modules: [1, 4]", "modules: [3, 2]"), "modules"),
        (("weight: 0.27", "weight: -1"), "weight"),
        (("weight: 0.27", "weight: 27"), "weight"),
        (("weight: 0.61", "weight: 0.5"), "weights add up to 0.89, less than 1"),
        (("name: КР-1", "name: Экзамен"), "'Экзамен' is listed twice"),
        (("date: 2026-12-25", "date: 2025-12-25"), "within the academic year 2026/27"),
        (("modules: [1, 4]", "modules: [1, 1]"), "outside the course modules"),
        (("card: https://www.hse.ru/", "card: https://example.com/"), "card"),
        (("date: 2026-12-25", "date: 25.12.2026"), "date"),
        (("status: обязательный", "status: сам"), "status"),
        (("title: Алгебра", 'title: НИС "Алгебра"'), "without quotes"),
        (("credits: 8", "credits: 8\ncolor: red"), "'color' was unexpected"),
        (("id: algebra", "id: calculus"), "file name"),
        (("weight: 0.27,", "weight: 0.27, threshold: 0.4,"), "'blocking' is a required property"),
        (("blocking: true }", "blocking: true, threshold: 35 }"), "threshold"),
        (('url: "https://www.hse.ru/org/persons/229698931"', "url: hse.ru"), "url"),
    ],
)
def test_rejects_bad_fields(change: tuple[str, str], message: str):
    errors = errors_of(MINIMAL.replace(*change))
    assert any(message in e for e in errors), errors


def test_stages_go_in_order():
    stage = MINIMAL[MINIMAL.index("  - modules: [1, 2]") :]
    errors = errors_of(MINIMAL + stage.replace("modules: [1, 2]", "modules: [2, 3]"))
    assert any("overlap" in e for e in errors), errors


def test_index_sorts_by_first_module_then_title():
    a = load_text(MINIMAL)
    b = {**a, "id": "cpp", "title": "C++", "modules": [3, 4]}
    c = {**a, "id": "calculus", "title": "Математический анализ", "modules": [1, 4]}
    assert [e["id"] for e in pud.index_entries([b, c, a])] == ["algebra", "calculus", "cpp"]


def test_real_files_are_valid():
    files = sorted((CONTENT / pud.DIR).glob("*.yaml"))
    assert files
    for path in files:
        pud.load(path)


def put(demo: Path, text: str = MINIMAL) -> None:
    (demo / pud.DIR).mkdir(exist_ok=True)
    (demo / pud.DIR / "algebra.yaml").write_text(text, encoding="utf-8")


def test_build_writes_index_and_pages(demo: Path):
    put(demo)
    res = build(demo, "--no-pdf")
    assert res.returncode == 0, res.stderr
    out = demo / "build" / "site-data" / "pud"
    index = json.loads((out / "index.json").read_text(encoding="utf-8"))
    assert index == [
        {
            "id": "algebra",
            "title": "Алгебра",
            "modules": [1, 4],
            "credits": 8,
            "status": "обязательный",
            "hasGrading": True,
        }
    ]
    page = json.loads((out / "algebra.json").read_text(encoding="utf-8"))
    assert page["grading"][0]["elements"][1]["parts"][0]["weight"] == 0.06


def test_lint_reports_bad_file(demo: Path):
    put(demo, MINIMAL.replace("weight: 0.27", "weight: 0"))
    res = lint(demo)
    assert res.returncode == 1
    assert "pud/algebra.yaml" in res.stdout


def test_lint_checks_a_syllabus_passed_alone(demo: Path):
    put(demo, MINIMAL.replace("weight: 0.27", "weight: 0"))
    res = lint(demo, str(demo / pud.DIR / "algebra.yaml"))
    assert res.returncode == 1
    assert "pud/algebra.yaml" in res.stdout


def test_index_takes_total_hours_from_volume():
    page = {**load_text(MINIMAL), "volume": "304 часа: 68 — лекции, 236 — самостоятельная работа"}
    assert pud.index_entries([page])[0]["hours"] == 304
    assert "hours" not in pud.index_entries([{**page, "volume": "по выбору"}])[0]
