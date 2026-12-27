import json

import pytest
import yaml

from schemas import check


@pytest.fixture
def schema(tmp_path, monkeypatch):
    (tmp_path / "demo.schema.json").write_text(
        json.dumps(
            {
                "$schema": "https://json-schema.org/draft/2020-12/schema",
                "type": "object",
                "additionalProperties": False,
                "properties": {
                    "date": {"type": "string", "format": "date", "description": "YYYY-MM-DD"},
                    "items": {"type": "array", "items": {"type": "integer"}},
                },
            }
        ),
        encoding="utf-8",
    )
    monkeypatch.setattr(check, "DIR", tmp_path)
    check._validator.cache_clear()
    yield
    check._validator.cache_clear()


def test_dates_stay_strings():
    assert check.load_yaml("date: 2026-12-25") == {"date": "2026-12-25"}


@pytest.mark.parametrize(
    "text",
    [
        "x: {<<: {a: .nan}, a: 2}",
        "x: {<<: {a: {z: 0, z: 1}}, a: 2}",
        "weight: .nan",
        "weight: .inf",
        "a: 1\nb: 2\na: 3",
        "x: [{a: 1, a: 2}]",
        "x: {<<: {a: 1, a: 2}}",
        "x: {<<: {a: 1}, <<: {b: 2}}",
        "a: &a {<<: *a}",
        "a: &a {x: 1, x: 2}\nb: {<<: *a}",
    ],
)
def test_yaml_that_json_cannot_hold_is_rejected(text: str):
    with pytest.raises(yaml.YAMLError):
        check.load_yaml(text)


def test_a_key_may_override_a_merged_one():
    assert check.load_yaml("a: &a {x: 1, y: 2}\nb: {<<: *a, x: 3}")["b"] == {"x": 3, "y": 2}
    assert check.load_yaml("a: &a {x: 1}\nb: &b {<<: *a, x: 2}\nc: {<<: *b}")["c"] == {"x": 2}
    assert check.load_yaml("b: {<<: [{weight: 1}, {weight: 2}]}")["b"] == {"weight": 1}
    # The first source of a list wins where two sources share a key.
    assert check.load_yaml("b: {<<: [{x: 1, y: 1}, {x: 2}]}")["b"] == {"x": 1, "y": 1}


@pytest.mark.usefixtures("schema")
def test_errors_name_the_path():
    data = check.load_yaml("date: 2026-13-45\nitems: [1, x]\ncolor: red")
    errors = check.validate("demo", data)
    assert "items[1]: 'x' is not of type 'integer'" in errors
    assert any(e.startswith("date: ") and e.endswith("(YYYY-MM-DD)") for e in errors)
    assert any(e.startswith("file: ") and "'color'" in e for e in errors)


@pytest.mark.usefixtures("schema")
def test_valid_data_has_no_errors():
    assert check.validate("demo", {"date": "2026-12-25", "items": [1, 2]}) == []
