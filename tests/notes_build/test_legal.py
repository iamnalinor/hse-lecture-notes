import json
from pathlib import Path

import pytest

from tests.support import build, lint

MANIFEST = """\
# yaml-language-server: $schema=../../../pipeline/schemas/legal-manifest.schema.json
groups:
  - id: study
    title: Учеба
documents:
  - slug: rules
    group: study
    short_title: Правила
    url: https://www.hse.ru/docs/1.html
    include_appendices: [1]
"""


def put_legal(demo: Path, manifest: str = MANIFEST) -> None:
    legal = demo / "legal"
    legal.mkdir()
    (legal / "manifest.yaml").write_text(manifest, encoding="utf-8")
    (legal / "rules.md").write_text("---\ntitle: Правила\n---\n\nТекст.\n", encoding="utf-8")
    (legal / "lock.json").write_text(json.dumps({"documents": {"rules": {}}}), encoding="utf-8")


def test_lint_accepts_valid_manifest(demo: Path):
    put_legal(demo)
    res = lint(demo)
    assert res.returncode == 0, res.stdout
    assert "legal/" not in res.stdout, res.stdout


def test_lint_of_the_lock_file_compares_it_with_the_documents(demo: Path):
    put_legal(demo)
    lock = demo / "legal" / "lock.json"
    lock.write_text('{"documents": {}}', encoding="utf-8")
    res = lint(demo, str(lock))
    assert res.returncode == 1
    assert "missing lock entry for 'rules'" in res.stdout, res.stdout


@pytest.mark.parametrize(
    ("old", "new", "expected"),
    [
        ("slug: rules", "slug: Rules", "documents[0].slug: 'Rules' does not match"),
        (
            "include_appendices: [1]",
            "include_appendices: [1]\n    pages: 3",
            "documents[0]: Additional properties are not allowed ('pages' was unexpected)",
        ),
        ("group: study", "group: money", "rules: unknown group 'money'"),
        ("slug: rules", "slug: theory", "slug 'theory' collides with a reserved route segment"),
    ],
)
def test_lint_reports_manifest_errors(demo: Path, old: str, new: str, expected: str):
    assert old in MANIFEST
    put_legal(demo, MANIFEST.replace(old, new, 1))
    res = lint(demo)
    assert res.returncode != 0
    assert f"legal/manifest.yaml: ERROR: {expected}" in res.stdout, res.stdout


def test_build_rejects_invalid_manifest(demo: Path):
    put_legal(demo, MANIFEST.replace("group: study", "group: money"))
    res = build(demo, "--no-pdf", "--no-html")
    assert res.returncode != 0
    assert "legal/manifest.yaml: rules: unknown group 'money'" in res.stderr, res.stderr
