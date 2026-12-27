"""Front matter of a document."""

from pathlib import Path

import pytest

from notes_build.common import BuildError, read_front_matter


@pytest.mark.parametrize("body", ["---\n\n---\n", "---\n# a comment\n---\n"])
def test_front_matter_without_fields_is_empty(tmp_path: Path, body: str):
    path = tmp_path / "a.md"
    path.write_text(body, encoding="utf-8")
    assert read_front_matter(path) == {}


@pytest.mark.parametrize("value", ["[]", "false", "0", '"text"', "[a, b]"])
def test_front_matter_that_is_not_a_mapping_is_an_error(tmp_path: Path, value: str):
    path = tmp_path / "a.md"
    path.write_text(f"---\n{value}\n---\n", encoding="utf-8")
    with pytest.raises(BuildError, match="list of"):
        read_front_matter(path)
