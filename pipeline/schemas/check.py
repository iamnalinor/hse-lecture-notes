"""Shape checks for repository YAML and JSON data: one JSON Schema per kind of file, next to this module.

A schema covers keys, types, enums, patterns and ranges. Rules that relate several fields (sums, order,
references to other files) stay in the code that loads the file. Editors pick YAML schemas up from the
`# yaml-language-server: $schema=...` line at the top of each data file.
"""

import json
from functools import cache
from pathlib import Path
from typing import Any

import yaml
from jsonschema import Draft202012Validator
from jsonschema.exceptions import ValidationError
from jsonschema.protocols import Validator

DIR = Path(__file__).resolve().parent


class _Loader(yaml.SafeLoader):
    """Safe loader that keeps dates as strings, so the data matches what JSON Schema and the site see."""


_Loader.yaml_implicit_resolvers = {
    first: [(tag, rx) for tag, rx in resolvers if tag != "tag:yaml.org,2002:timestamp"]
    for first, resolvers in yaml.SafeLoader.yaml_implicit_resolvers.items()
}


def load_yaml(text: str) -> Any:
    return yaml.load(text, Loader=_Loader)


@cache
def _validator(name: str) -> Validator:
    schema = json.loads((DIR / f"{name}.schema.json").read_text(encoding="utf-8"))
    Draft202012Validator.check_schema(schema)
    return Draft202012Validator(schema, format_checker=Draft202012Validator.FORMAT_CHECKER)


def _where(error: ValidationError) -> str:
    path = "".join(f"[{p}]" if isinstance(p, int) else f".{p}" for p in error.absolute_path)
    return path.lstrip(".") or "file"


def validate(name: str, data: object) -> list[str]:
    """Errors of `data` against `<name>.schema.json`, as `path: message`, with the field's description."""
    return [f"{_where(e)}: {e.message}{_hint(e)}" for e in _validator(name).iter_errors(data)]


def _hint(error: ValidationError) -> str:
    description = error.schema.get("description") if isinstance(error.schema, dict) else None
    return f" ({description})" if description else ""
