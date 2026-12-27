from pathlib import Path

import pytest

from search_index import corpus


@pytest.fixture(scope="session")
def real_corpus() -> corpus.Corpus:
    """The index of the repository's own content; it takes most of a minute, so the tests share it."""
    return corpus.collect_corpus(Path(__file__).resolve().parents[2] / "content")
