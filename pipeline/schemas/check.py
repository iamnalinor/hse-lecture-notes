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

    def __init__(self, stream: str) -> None:
        super().__init__(stream)
        self._flattening: set[yaml.MappingNode] = set()
        self._flattened: set[yaml.MappingNode] = set()

    def flatten_mapping(self, node: yaml.MappingNode) -> None:
        # PyYAML recursively flattens merge sources in place. Check each original mapping once,
        # before inherited keys become indistinguishable from explicit overrides.
        if node in self._flattened:
            return
        if node in self._flattening:
            raise ConstructorError(None, None, "cyclic YAML merge", node.start_mark)
        has_merge = self._reject_repeated_keys(node)
        self._flattening.add(node)
        super().flatten_mapping(node)
        if has_merge:
            # When this mapping is reused as a source PyYAML takes the first occurrence.
            # Expose only the effective value, including any explicit override.
            node.value = list({self.construct_object(k): (k, v) for k, v in node.value}.values())
        self._flattening.remove(node)
        self._flattened.add(node)

    def _reject_repeated_keys(self, node: yaml.MappingNode) -> bool:
        seen = set()
        merged = False
        for key, _ in node.value:
            if key.tag == "tag:yaml.org,2002:merge":
                if merged:
                    raise ConstructorError(
                        None, None, "repeated <<: use a list of merge sources", key.start_mark
                    )
                merged = True
                continue
            name = self.construct_object(key, deep=True)
            if not isinstance(name, Hashable):
                raise ConstructorError(None, None, "unhashable mapping key", key.start_mark)
            if name in seen:
                raise ConstructorError(
                    "while constructing a mapping", node.start_mark, f"repeated key {name!r}", key.start_mark
                )
            seen.add(name)
        return merged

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
