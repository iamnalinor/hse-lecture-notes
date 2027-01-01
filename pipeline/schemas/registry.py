"""Repository paths for structured data and the tools responsible for other formats."""

import json
import re
from pathlib import Path
from typing import Never

import yaml

from schemas import check

ROOT = check.DIR.parents[1]
PATTERNS = {
    "content/chat-suggestions/*.yaml": "chat-suggestions",
    "content/legal/manifest.yaml": "legal-manifest",
    "content/legal/lock.json": "legal-lock",
    "content/legal/title-format.json": "legal-title-format",
    "content/legal/rounding-clause.json": "rounding-clause",
    "content/prep/*/*-bank.yaml": "ticket-bank",
    "content/program/course-names.json": "course-names",
    "content/program/curriculum-*.yaml": "curriculum",
    "content/program/topics.yaml": "topics",
    "content/pud/*.yaml": "pud",
    "tests/fixtures/demo/program/topics.yaml": "topics",
    "tests/fixtures/demo/pud/*.yaml": "pud",
    "pipeline/templates/courses.json": "courses",
    "backend/policy.json": "policy",
    "backend/src/chat/tools/search-policy.json": "search-policy",
    "web/better-judge-provenance.json": "better-judge-provenance",
    "web/scripts/integrity/networks.json": "networks",
    "web/src/shared/chat/messages/response-verbs.json": "response-verbs",
    "web/tests/support/chat-markdown-links.json": "chat-markdown-links",
    "web/tests/support/chat-suggestion-cases.json": "chat-suggestion-cases",
    "web/tests/support/network-addresses.json": "network-addresses",
    "web/tests/e2e/contests-live/ejudge-seed.json": "ejudge-seed",
}
EXCLUDED = {
    "pipeline/schemas/*.schema.json": "Checked against the Draft 2020-12 meta-schema in test_data_files.",
    ".github/actions/*/action.yml": "GitHub composite action metadata.",
    ".github/workflows/*.yml": "GitHub Actions workflow syntax.",
    ".github/dependabot.yml": "Dependabot configuration.",
    ".yamllint.yaml": "Parsed by yamllint itself.",
    "lefthook.yml": "Lefthook configuration has an upstream schema.",
    "web/.jscpd.json": "jscpd configuration.",
    "**/tsconfig.json": "TypeScript configuration.",
    "web/tsconfig.base.json": "Shared TypeScript configuration.",
    "**/package.json": "Package manager manifest.",
    "**/biome.json": "Biome configuration.",
}
HEADER = re.compile(r"# yaml-language-server: \$schema=(\S+)\n")


def data_files() -> dict[str, list[Path]]:
    files: dict[str, list[Path]] = {}
    for pattern, kind in PATTERNS.items():
        files.setdefault(kind, []).extend(sorted(ROOT.glob(pattern)))
    return files


def kind_for(path: Path) -> str | None:
    relative = path.resolve().relative_to(ROOT, walk_up=True)
    return next((kind for pattern, kind in PATTERNS.items() if relative.full_match(pattern)), None)


def _json_object(pairs: list[tuple[str, object]]) -> dict[str, object]:
    result = {}
    for key, value in pairs:
        if key in result:
            raise ValueError(f"duplicate JSON key {key!r}")
        result[key] = value
    return result


def _invalid_constant(value: str) -> Never:
    # Python accepts NaN and infinities by default, but JSON.parse in the site rejects them.
    raise ValueError(f"invalid JSON number {value}")


def errors(path: Path, kind: str) -> list[str]:
    """Parse the registered format and check editor associations on YAML sources."""
    issues = []
    try:
        text = path.read_text(encoding="utf-8")
        if path.suffix == ".json":
            data = json.loads(text, object_pairs_hook=_json_object, parse_constant=_invalid_constant)
        else:
            header = HEADER.match(text)
            schema = check.DIR / f"{kind}.schema.json"
            if not header or (path.parent / header[1]).resolve() != schema:
                relative = schema.relative_to(path.parent.resolve(), walk_up=True)
                issues.append(f"expected # yaml-language-server: $schema={relative}")
            data = check.load_yaml(text)
    except (OSError, ValueError, yaml.YAMLError) as exc:
        return [str(exc)]
    return [*issues, *check.validate(kind, data)]
