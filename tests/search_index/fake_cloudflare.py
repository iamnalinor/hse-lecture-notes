"""In-memory D1 (SQLite with the real migrations) and Vectorize for the sync tests."""

import sqlite3
from collections.abc import Sequence
from pathlib import Path
from typing import Any

from search_index import cloudflare

MIGRATIONS = Path(__file__).resolve().parents[2] / "backend/migrations"


class InterruptedSyncError(RuntimeError):
    pass


class FakeBackend:
    """`writes_left`: how many D1 requests that change data succeed before the connection breaks."""

    def __init__(self) -> None:
        self.db = sqlite3.connect(":memory:")
        self.db.row_factory = sqlite3.Row
        for path in sorted(MIGRATIONS.glob("*.sql")):
            self.db.executescript(path.read_text(encoding="utf-8"))
        self.writes_left: int | None = None
        self.vectors: set[str] = set()
        self.embedded: list[str] = []
        self.sql: list[str] = []

    def _consume_write(self, label: str) -> None:
        if self.writes_left is None:
            return
        if self.writes_left == 0:
            raise InterruptedSyncError(label)
        self.writes_left -= 1

    def d1_query(self, sql: str, params: list[Any] | None = None) -> list[dict[str, Any]]:
        normalized = " ".join(sql.split())
        self.sql.append(normalized)
        if not sql.lstrip().startswith("SELECT"):
            self._consume_write(normalized)
        with self.db:
            return [dict(r) for r in self.db.execute(sql, params or [])]

    def d1_batch(self, statements: Sequence[cloudflare.D1Statement]) -> list[list[dict[str, Any]]]:
        if not statements:
            return []
        normalized = [" ".join(sql.split()) for sql, _ in statements]
        self.sql.extend(normalized)
        if any(not sql.lstrip().startswith("SELECT") for sql, _ in statements):
            self._consume_write(normalized[0])
        with self.db:
            return [[dict(r) for r in self.db.execute(sql, list(params or []))] for sql, params in statements]

    def embed_texts(self, texts: list[str]) -> list[list[float]]:
        self.embedded.extend(texts)
        return [[0.1] for _ in texts]

    def vector_ids(self) -> set[str]:
        return set(self.vectors)

    def wait_for_mutation(self, pending: dict[str, Any]) -> None:
        assert pending["mutation_id"] == "change"
        if "vector_format" in pending:
            assert pending["vector_format"] == cloudflare.VECTOR_FORMAT

    def vectorize_upsert(self, vectors: list[dict[str, Any]]) -> str:
        assert all(
            set(v["metadata"]) == {"course", "doc_kind", "block_kind", "content_hash", "vector_format"}
            and v["metadata"]["vector_format"] == cloudflare.VECTOR_FORMAT
            for v in vectors
        )
        self.vectors.update(v["id"] for v in vectors)
        return "change"

    def vectorize_delete(self, ids: list[str]) -> str:
        self.vectors.difference_update(ids)
        return "change"
