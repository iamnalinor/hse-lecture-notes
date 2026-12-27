"""In-memory D1 (SQLite with the real migrations) and Vectorize for the sync tests."""

import sqlite3
from pathlib import Path
from typing import Any

from search_index import cloudflare

MIGRATIONS = Path(__file__).resolve().parents[2] / "backend/migrations"


class InterruptedSyncError(RuntimeError):
    pass


class FakeBackend:
    """`writes_left`: how many D1 statements that change data succeed before the connection breaks."""

    def __init__(self) -> None:
        self.db = sqlite3.connect(":memory:")
        self.db.row_factory = sqlite3.Row
        for path in sorted(MIGRATIONS.glob("*.sql")):
            self.db.executescript(path.read_text(encoding="utf-8"))
        self.writes_left: int | None = None
        self.vectors: set[str] = set()
        self.embedded: list[str] = []
        self.sql: list[str] = []

    def d1_query(self, sql: str, params: list[Any] | None = None) -> list[dict[str, Any]]:
        self.sql.append(" ".join(sql.split()))
        if self.writes_left is not None and not sql.lstrip().startswith("SELECT"):
            if self.writes_left == 0:
                raise InterruptedSyncError(self.sql[-1])
            self.writes_left -= 1
        return [dict(r) for r in self.db.execute(sql, params or [])]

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
