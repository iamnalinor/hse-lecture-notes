import json
import os
import re
from pathlib import Path

import pytest
from jsonschema import Draft202012Validator

from notes_build.common import CONTENT
from schemas import check

KINDS = {
    "chat-suggestions": sorted((CONTENT / "chat-suggestions").glob("*.yaml")),
    "legal-manifest": [CONTENT / "legal" / "manifest.yaml"],
    "ticket-bank": sorted((CONTENT / "prep").glob("*/*-bank.yaml")),
    "curriculum": sorted((CONTENT / "program").glob("curriculum-*.yaml")),
    "pud": sorted((CONTENT / "pud").glob("*.yaml")),
}
FILES = [(kind, path) for kind, paths in KINDS.items() for path in paths]
HEADER = re.compile(r"# yaml-language-server: \$schema=(\S+)\n")


@pytest.mark.parametrize("path", sorted(check.DIR.glob("*.schema.json")), ids=lambda p: p.name)
def test_schema_is_valid(path: Path):
    Draft202012Validator.check_schema(json.loads(path.read_text(encoding="utf-8")))


def test_every_schema_has_data_files():
    assert {p.name.removesuffix(".schema.json") for p in check.DIR.glob("*.schema.json")} == set(KINDS)
    assert all(KINDS.values())


@pytest.mark.parametrize(("kind", "path"), FILES, ids=lambda x: x if isinstance(x, str) else x.name)
def test_data_file_matches_its_schema(kind: str, path: Path):
    text = path.read_text(encoding="utf-8")
    header = HEADER.match(text)
    assert header, f"{path}: the first line names the schema for editors"
    schema = (path.parent / header.group(1)).resolve()
    assert schema == check.DIR / f"{kind}.schema.json", os.path.relpath(schema)
    assert check.validate(kind, check.load_yaml(text)) == []
