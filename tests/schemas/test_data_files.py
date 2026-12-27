import json
import subprocess
import sys
from pathlib import Path

import pytest
from jsonschema import Draft202012Validator

from schemas import check, registry

KINDS = registry.data_files()


@pytest.mark.parametrize("path", sorted(check.DIR.glob("*.schema.json")), ids=lambda p: p.name)
def test_schema_is_valid(path: Path):
    Draft202012Validator.check_schema(json.loads(path.read_text(encoding="utf-8")))


def test_every_schema_has_data_files():
    assert {p.name.removesuffix(".schema.json") for p in check.DIR.glob("*.schema.json")} == set(KINDS)
    assert all(KINDS.values())


def tracked_files() -> list[Path]:
    files = subprocess.check_output(
        ["git", "ls-files", "-z", "*.yaml", "*.yml", "*.json"], cwd=registry.ROOT, text=True
    )
    return [Path(name) for name in files.split("\0") if name]


def test_every_structured_file_is_accounted_for():
    for path in tracked_files():
        matches = [pattern for pattern in registry.PATTERNS if path.full_match(pattern)]
        exclusions = [reason for pattern, reason in registry.EXCLUDED.items() if path.full_match(pattern)]
        assert len(matches) + len(exclusions) == 1 and all(exclusions), path


def test_yaml_style():
    paths = [path for path in tracked_files() if path.suffix in {".yaml", ".yml"}]
    subprocess.run([sys.executable, "-m", "yamllint", "--strict", *paths], cwd=registry.ROOT, check=True)


def test_all_registered_data():
    subprocess.run([sys.executable, "pipeline/check_data.py"], cwd=registry.ROOT, check=True)


@pytest.mark.parametrize(
    ("kind", "key", "invalid"),
    [
        ("policy", "maxQuestionChars", 0),
        ("policy", "maxHistoryChars", 0),
        ("policy", "maxResponseChars", 0),
        ("policy", "maxRunDurationMs", 0),
        ("policy", "allowanceTtlMs", 0),
        ("policy", "sessionTtlMs", 0),
        ("policy", "maxToolRounds", 1),
        ("courses", "date_exceptions", {"algebra": {"2026-02-30": "rescheduled"}}),
        ("legal-title-format", "pattern", "["),
        ("networks", "cloudflareRanges", ["192.0.2.0/33"]),
        ("better-judge-provenance", "release", "main"),
        ("network-addresses", "resolver", "256.0.0.1"),
        ("ejudge-seed", "unknown", True),
    ],
)
def test_invalid_json_fields(kind: str, key: str, invalid: object):
    data = json.loads(KINDS[kind][0].read_text(encoding="utf-8"))
    data[key] = invalid
    assert check.validate(kind, data)
