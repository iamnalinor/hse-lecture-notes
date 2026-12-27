import json
import re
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
        ("policy", "maxBodyBytes", 255),
        ("policy", "maxHistoryChars", 1999),
        ("policy", "maxResponseChars", 0),
        ("policy", "maxRunDurationMs", 999),
        ("policy", "staleRunTimeoutMs", 0),
        ("policy", "allowanceTtlMs", 999),
        ("policy", "sessionTtlMs", 999),
        ("policy", "threadsPageSize", 0),
        ("policy", "maxToolRounds", 1),
        ("courses", "date_exceptions", {"algebra": {"2026-02-30": "rescheduled"}}),
        ("legal-title-format", "pattern", "["),
        ("networks", "cloudflareRanges", ["192.0.2.0/33"]),
        ("better-judge-provenance", "release", "main"),
        ("network-addresses", "resolver", "256.0.0.1"),
        ("chat-suggestion-cases", "lists", []),
        ("ejudge-seed", "unknown", True),
    ],
)
def test_invalid_json_fields(kind: str, key: str, invalid: object):
    data = json.loads(KINDS[kind][0].read_text(encoding="utf-8"))
    data[key] = invalid
    assert check.validate(kind, data)


def test_policy_minimums_agree_with_the_admin_tool():
    """`set-policy` reads the floors from the TypeScript; the default file is checked by the schema."""
    source = (registry.ROOT / "backend/scripts/admin-policy.ts").read_text(encoding="utf-8")
    block = source.split("MINIMUMS", 1)[1].split("};", 1)[0]
    typescript = dict(re.findall(r"(\w+): (\d+)", block))
    schema = json.loads((check.DIR / "policy.schema.json").read_text(encoding="utf-8"))["properties"]
    for name, minimum in typescript.items():
        assert schema[name].get("minimum") == int(minimum), name


def test_zero_disables_only_the_minute_limit():
    data = json.loads(KINDS["policy"][0].read_text(encoding="utf-8"))
    data["rateLimitPerMinute"] = 0
    assert check.validate("policy", data) == []
    data["rateLimitPerMinute"] = -1
    assert check.validate("policy", data)
