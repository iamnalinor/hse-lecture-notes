import hashlib
import json
from pathlib import Path

import pytest

from notes_build.legal import legal_asset_problems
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
    record = {
        "url": "https://www.hse.ru/docs/1.html",
        "official_title": "Правила",
        "download_url": "https://www.hse.ru/data/rules.docx",
        "docx_sha256": "a" * 64,
        "generator_sha256": "b" * 64,
        "markdown_sha256": hashlib.sha256((legal / "rules.md").read_bytes()).hexdigest(),
        "included_appendices_sha256": {"1": "c" * 64},
        "adopted_date": "2026-09-01",
        "effective_date": "2026-09-01",
        "last_amendment_date": None,
        "status": "active",
        "scope_note": "",
        "amendments": [],
        "external_appendices": [],
    }
    (legal / "lock.json").write_text(json.dumps({"documents": {"rules": record}}), encoding="utf-8")


def test_an_image_is_checked_by_whatever_name_it_is_called():
    data = b"the image"
    stored = f"{hashlib.sha1(data).hexdigest()[:12]}.png"
    for shown in (f"![a](fig/{stored})", f'<td><img src="fig/{stored}" alt="a" /></td>'):
        assert legal_asset_problems("doc", shown, {stored: data}) == []
        assert legal_asset_problems("doc", shown, {stored: data[:-1]}) == [
            f"damaged image assets/doc/{stored}"
        ]
    assert legal_asset_problems("doc", "![a](fig/missing.png)", {}) == [
        "missing image assets/doc/missing.png"
    ]
    assert legal_asset_problems("doc", "", {stored: data}) == [f"unused image assets/doc/{stored}"]


def test_an_address_with_fig_inside_is_not_a_local_image():
    link = "[Форма](https://www.hse.ru/fig/forms/01.pdf) https://www.hse.ru/fig/02.pdf"
    for shown in (link, "[бланк](fig/forms.pdf)"):
        assert legal_asset_problems("doc", shown, {}) == []
    figure = Path(__file__).parents[1] / "fixtures" / "escaped-figure.md"
    assert legal_asset_problems("doc", figure.read_text(encoding="utf-8"), {}) == [
        "missing image assets/doc/a.png"
    ]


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
