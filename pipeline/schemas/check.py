"""Shape checks for repository YAML and JSON data: one JSON Schema per kind of file, next to this module.

A schema covers keys, types, enums, patterns and ranges. Rules that relate several fields (sums, order,
references to other files) stay in the code that loads the file. Editors pick YAML schemas up from the
`# yaml-language-server: $schema=...` line at the top of each data file.
"""

import json
import math
from collections.abc import Hashable
from functools import cache
from pathlib import Path
from typing import Any

import yaml
from jsonschema import Draft202012Validator
from jsonschema.exceptions import ValidationError
from jsonschema.protocols import Validator
from yaml.constructor import ConstructorError

DIR = Path(__file__).resolve().parent


class _Loader(yaml.SafeLoader):
    """Safe loader for data that goes to JSON: dates stay strings, repeated keys and NaN are errors."""

    def construct_mapping(self, node: yaml.MappingNode, deep: bool = False) -> dict:
        self._reject_repeated_keys(node)
        return super().construct_mapping(node, deep=deep)

    def _reject_repeated_keys(self, node: yaml.MappingNode) -> None:
        """One name per mapping, in each merge source too; a merged key may repeat only to be overridden."""
        seen = set()
        for key, value in node.value:
            if key.tag == "tag:yaml.org,2002:merge":
                sources = value.value if isinstance(value, yaml.SequenceNode) else [value]
                for source in sources:
                    if isinstance(source, yaml.MappingNode):
                        self._reject_repeated_keys(source)
                continue
            name = self.construct_object(key, deep=True)
            if not isinstance(name, Hashable):
                break  # The base class reports it.
            if name in seen:
                raise ConstructorError(
                    "while constructing a mapping", node.start_mark, f"repeated key {name!r}", key.start_mark
                )
            seen.add(name)

    def construct_finite_float(self, node: yaml.ScalarNode) -> float:
        value = self.construct_yaml_float(node)
        if not math.isfinite(value):
            raise ConstructorError(None, None, f"{node.value} is not a finite number", node.start_mark)
        return value


_Loader.add_constructor("tag:yaml.org,2002:float", _Loader.construct_finite_float)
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
