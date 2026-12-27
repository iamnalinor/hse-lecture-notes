"""Cloudflare side of the chat search index: REST client (D1, Workers AI bge-m3, Vectorize v2) and the
incremental sync of a corpus into D1 (SQLite + FTS5) and Vectorize.

Each document's row, blocks, FTS entries and outgoing references are written in a single D1 batch
transaction so an interruption never leaves a document half-updated or missing from FTS. Vectorize
mutations are journaled in D1 so an interrupted run can be rerun safely.
"""

import json
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid
from collections.abc import Iterator, Sequence
from typing import Any, Protocol

from .corpus import IndexedBlock, IndexedDocument, Reference, sha256_hex

CHUNKING_VERSION = 2
EMBEDDING_MODEL = "@cf/baai/bge-m3"
EMBEDDING_DIMENSIONS = 1024
# What a stored vector was made of. Raise the number when `_vector_text` changes: the next full sync embeds
# every block again. An index without the marker has format 1 of the model named in its `index_meta`.
VECTOR_FORMAT = f"{EMBEDDING_MODEL}/1"
# Vectorize get_by_ids rejects more ids per request (error 40007).
VECTORIZE_GET_MAX_IDS = 20
# Vectors per embedding call and Vectorize mutation: fewer mutations, fewer confirmation polls.
VECTOR_BATCH = 50
FTS_ROWID_MARKER = "fts_rowid_aligned_v1"
VECTOR_FORMAT_MARKER = "vector_format"
# A sync that would delete more blocks than this (and a fifth of the index) is a wrong source, not an edit.
MASS_DELETION_BLOCKS = 50
MASS_DELETION_SHARE = 0.2

_REQUEST_ATTEMPTS = 7
_SERVER_ERRORS = {500, 502, 503, 504}
# Vectorize applies a mutation asynchronously and sometimes takes longer than three minutes.
_MUTATION_TIMEOUT_S = 600
_ERROR_DETAIL_CHARS = 500

# D1 limits one statement to 100 bound parameters: batch sizes keep every statement under it.
_DOC_COLUMNS = (
    "id, course, doc_kind, doc_id, order_index, title, date, outline_json, body_tex, content_hash, updated_at"
)
_BLOCK_UPSERT_BATCH = 5  # 5 rows * 15 bound parameters (vectorized is the literal 0)
_BLOCK_DELETE_BATCH = 40
_REFERENCE_DELETE_BATCH = 50
_REFERENCE_INSERT_BATCH = 30  # 30 rows * 3 bound parameters (src, dst, src_hash)
_VECTOR_DELETE_BATCH = 80
_BLOCK_READ_BATCH = 80

_FTS_INSERT_SELECT = """INSERT INTO course_blocks_fts
             (rowid, id, course, doc_kind, block_kind, title, statement_tex, proof_tex, lemmas)
           SELECT rowid, id, course, doc_kind, block_kind, title, statement_tex, proof_tex, lemmas
           FROM course_blocks"""
_UPSERT_CONFIG = "INSERT OR REPLACE INTO service_config (key, value_json, updated_at) VALUES "
_PENDING_KEY = "pending_vector_mutation"

PendingMutation = dict[str, Any]  # {"action": "upsert"|"delete", "mutation_id", "ids" | "blocks"}
D1Statement = tuple[str, Sequence[Any] | None]


class UnconfirmedMutationError(RuntimeError):
    pass


class MassDeletionError(RuntimeError):
    pass


class IndexBackend(Protocol):
    """What the sync needs from Cloudflare: `CloudflareClient`, or an in-memory fake in tests."""

    def d1_query(self, sql: str, params: list[Any] | None = None) -> list[dict[str, Any]]: ...
    def d1_batch(self, statements: Sequence[D1Statement]) -> list[list[dict[str, Any]]]: ...
    def embed_texts(self, texts: list[str]) -> list[list[float]]: ...
    def vector_ids(self) -> set[str]: ...
    def wait_for_mutation(self, pending: PendingMutation) -> None: ...
    def vectorize_upsert(self, vectors: list[dict[str, Any]]) -> str: ...
    def vectorize_delete(self, ids: list[str]) -> str: ...


def _marks(count: int) -> str:
    return ", ".join("?" for _ in range(count))


def _batches[T](items: Sequence[T], size: int) -> Iterator[Sequence[T]]:
    for start in range(0, len(items), size):
        yield items[start : start + size]


def _now_ms() -> int:
    return int(time.time() * 1000)


class _NoRedirects(urllib.request.HTTPRedirectHandler):
    """urllib repeats the Authorization header on a redirect, whatever the new host is: fail instead."""

    def redirect_request(self, *_args: Any, **_kwargs: Any) -> None:
        return None


_OPENER = urllib.request.build_opener(_NoRedirects)


class CloudflareClient:
    def __init__(self, account_id: str, api_token: str, d1_id: str, vec_index: str) -> None:
        self.account_id = account_id
        self.api_token = api_token
        self.d1_id = d1_id
        self.vec_index = vec_index
        self.base = f"https://api.cloudflare.com/client/v4/accounts/{account_id}"

    def _req(
        self,
        method: str,
        path: str,
        body: bytes | dict[str, Any] | None = None,
        content_type: str = "application/json",
    ) -> Any:
        data = json.dumps(body).encode("utf-8") if isinstance(body, dict) else body
        req = urllib.request.Request(
            f"{self.base}{path}",
            data=data,
            method=method,
            headers={"Authorization": f"Bearer {self.api_token}", "Content-Type": content_type},
        )
        for attempt in range(_REQUEST_ATTEMPTS):
            try:
                with _OPENER.open(req, timeout=60) as resp:
                    result = json.loads(resp.read().decode("utf-8"))
            except urllib.error.HTTPError as exc:
                delay = self._retry_delay(method, exc, attempt)
                if delay is None:
                    detail = exc.read().decode("utf-8", errors="replace")[:_ERROR_DETAIL_CHARS]
                    raise RuntimeError(f"Cloudflare API {method} {path} HTTP {exc.code}: {detail}") from exc
                time.sleep(delay)
            else:
                if not result.get("success"):
                    raise RuntimeError(
                        f"Cloudflare API {method} {path}: {str(result.get('errors'))[:_ERROR_DETAIL_CHARS]}"
                    )
                return result
        raise AssertionError("unreachable: the last attempt either returns or raises")

    @staticmethod
    def _retry_delay(method: str, exc: urllib.error.HTTPError, attempt: int) -> float | None:
        """Seconds to wait before the next attempt, or None if this failure must not be retried."""
        # 429 is rejected before processing, so any method may retry it; a 5xx POST may
        # already have applied and is never replayed.
        rate_limited = exc.code == 429
        retryable = rate_limited or (method == "GET" and exc.code in _SERVER_ERRORS)
        if not retryable or attempt == _REQUEST_ATTEMPTS - 1 or (not rate_limited and attempt >= 3):
            return None
        retry_after = exc.headers.get("Retry-After", "") if exc.headers else ""
        if retry_after.isdigit():
            return int(retry_after)
        # The account-wide API limit is per 5 minutes: wait 15 s, 30 s, … up to 2 min.
        return min(15 * 2**attempt, 120) if rate_limited else 2**attempt

    def d1_query(self, sql: str, params: list[Any] | None = None) -> list[dict[str, Any]]:
        payload: dict[str, Any] = {"sql": sql}
        if params:
            payload["params"] = params
        res = self._req("POST", f"/d1/database/{self.d1_id}/query", payload)
        # One statement gives one result. Without its confirmation a lost write would look like an empty read.
        results = res.get("result")
        if not isinstance(results, list) or len(results) != 1 or results[0].get("success") is not True:
            raise RuntimeError(f"D1 did not confirm the statement: {str(res)[:_ERROR_DETAIL_CHARS]}")
        return results[0].get("results") or []

    def d1_batch(self, statements: Sequence[D1Statement]) -> list[list[dict[str, Any]]]:
        """Execute interdependent statements in one atomic D1 transaction via the REST batch endpoint."""
        if not statements:
            return []
        payload = {
            "batch": [
                {"sql": sql, "params": list(params)} if params else {"sql": sql} for sql, params in statements
            ]
        }
        res = self._req("POST", f"/d1/database/{self.d1_id}/query", payload)
        results = res.get("result")
        if (
            not isinstance(results, list)
            or len(results) != len(statements)
            or any(not isinstance(item, dict) or item.get("success") is not True for item in results)
        ):
            raise RuntimeError(f"D1 did not confirm the batch: {str(res)[:_ERROR_DETAIL_CHARS]}")
        return [item.get("results") or [] for item in results]

    def embed_texts(self, texts: list[str]) -> list[list[float]]:
        res = self._req("POST", f"/ai/run/{EMBEDDING_MODEL}", {"text": texts})
        data = (res.get("result") or {}).get("data")
        if not isinstance(data, list) or len(data) != len(texts):
            raise RuntimeError(f"Unexpected Workers AI embedding response: {str(res)[:300]}")
        return data

    @property
    def vector_path(self) -> str:
        return f"/vectorize/v2/indexes/{self.vec_index}"

    def vector_ids(self) -> set[str]:
        ids: set[str] = set()
        cursor = ""
        while True:
            query = urllib.parse.urlencode({"count": 1000, "cursor": cursor} if cursor else {"count": 1000})
            page = self._req("GET", f"{self.vector_path}/list?{query}")["result"]
            ids.update(row["id"] for row in page["vectors"])
            if not page["isTruncated"]:
                return ids
            if not page.get("nextCursor") or page["nextCursor"] == cursor:
                raise RuntimeError("Incomplete Vectorize inventory")
            cursor = page["nextCursor"]

    def _vectors_by_ids(self, ids: list[str]) -> list[dict[str, Any]]:
        rows: list[dict[str, Any]] = []
        for part_ids in _batches(ids, VECTORIZE_GET_MAX_IDS):
            part = self._req("POST", f"{self.vector_path}/get_by_ids", {"ids": list(part_ids)})["result"]
            if not isinstance(part, list):
                raise RuntimeError("Invalid Vectorize get_by_ids response")  # noqa: TRY004 -- API failure, not a caller type error
            rows.extend(part)
        return rows

    def wait_for_mutation(self, pending: PendingMutation) -> None:
        mutation_id = pending["mutation_id"]
        if not mutation_id:
            raise RuntimeError("Missing Vectorize mutation ID")
        deadline = time.monotonic() + _MUTATION_TIMEOUT_S
        expected = dict(pending.get("blocks", []))
        vector_format = pending.get("vector_format")
        is_delete = pending["action"] == "delete"
        ids = pending["ids"] if is_delete else list(expected)
        delay = 2.0
        while time.monotonic() < deadline:
            info = self._req("GET", f"{self.vector_path}/info")["result"]
            if info.get("processedUpToMutation") == mutation_id:
                return
            # The index only exposes its latest processed mutation. Compare the actual
            # postcondition if unrelated work has already advanced the marker.
            if is_delete:
                if not self._vectors_by_ids(ids):
                    return
            elif vector_format:
                # A legacy journal cannot prove which model produced a matching text hash.
                rows = self._vectors_by_ids(ids)
                actual = {row["id"]: row.get("metadata") or {} for row in rows}
                if actual.keys() == expected.keys() and all(
                    meta.get("content_hash") == expected[key] and meta.get("vector_format") == vector_format
                    for key, meta in actual.items()
                ):
                    return
            # Back off: every poll is two API calls against the account-wide rate limit.
            time.sleep(delay)
            delay = min(delay * 1.5, 15.0)
        raise UnconfirmedMutationError(f"Vectorize mutation {mutation_id} still unconfirmed; rerun the sync")

    def vectorize_upsert(self, vectors: list[dict[str, Any]]) -> str:
        boundary = uuid.uuid4().hex
        ndjson = "\n".join(json.dumps(v) for v in vectors)
        body = (
            f"--{boundary}\r\n"
            'Content-Disposition: form-data; name="vectors"; filename="vectors.ndjson"\r\n'
            f"Content-Type: application/x-ndjson\r\n\r\n{ndjson}\r\n--{boundary}--\r\n"
        ).encode()
        response = self._req(
            "POST", f"{self.vector_path}/upsert", body, f"multipart/form-data; boundary={boundary}"
        )
        return response["result"]["mutationId"]

    def vectorize_delete(self, ids: list[str]) -> str:
        response = self._req("POST", f"{self.vector_path}/delete_by_ids", {"ids": ids})
        return response["result"]["mutationId"]


def finish_vector_mutation(cf: IndexBackend, pending: PendingMutation) -> None:
    cf.wait_for_mutation(pending)
    if pending["action"] == "delete":
        ids = pending["ids"]
        update: D1Statement = (
            f"UPDATE course_blocks SET vectorized = 0 WHERE id IN ({_marks(len(ids))})",
            ids,
        )
    else:
        # A text-only sync may have changed the block while the mutation was pending.
        pairs = pending["blocks"]
        sql = (
            "UPDATE course_blocks SET vectorized = 1 "
            f"WHERE (id, content_hash) IN ({', '.join('(?, ?)' for _ in pairs)})"
        )
        update = (sql, [v for pair in pairs for v in pair])
    cf.d1_batch([update, (f"DELETE FROM service_config WHERE key = '{_PENDING_KEY}'", None)])


def record_vector_mutation(cf: IndexBackend, pending: PendingMutation) -> None:
    cf.d1_query(f"{_UPSERT_CONFIG}('{_PENDING_KEY}', ?, ?)", [json.dumps(pending), _now_ms()])
    finish_vector_mutation(cf, pending)


def _vector_text(block: IndexedBlock) -> str:
    return f"{block.title}\n{block.statement_tex[:1200]}"


def submit_vector_blocks(cf: IndexBackend, chunk: Sequence[IndexedBlock]) -> None:
    embeddings = cf.embed_texts([_vector_text(b) for b in chunk])
    vectors = [
        {
            "id": b.id,
            "values": emb,
            "metadata": {
                "course": b.course,
                "doc_kind": b.doc_kind,
                "block_kind": b.block_kind,
                "content_hash": b.content_hash,
                "vector_format": VECTOR_FORMAT,
            },
        }
        for b, emb in zip(chunk, embeddings, strict=True)
    ]
    record_vector_mutation(
        cf,
        {
            "mutation_id": cf.vectorize_upsert(vectors),
            "action": "upsert",
            "vector_format": VECTOR_FORMAT,
            "blocks": [(b.id, b.content_hash) for b in chunk],
        },
    )


def _ensure_fts_rowid_alignment(cf: IndexBackend) -> None:
    """Rebuild FTS once in one transaction so its rowids equal course_blocks.rowid (deletes go by rowid)."""
    if cf.d1_query("SELECT 1 FROM service_config WHERE key = ?", [FTS_ROWID_MARKER]):
        return
    cf.d1_batch(
        [
            ("DELETE FROM course_blocks_fts", None),
            (_FTS_INSERT_SELECT, None),
            (f"{_UPSERT_CONFIG}(?, 'true', ?)", [FTS_ROWID_MARKER, _now_ms()]),
        ]
    )


def _fts_delete_statement(ids: Sequence[str]) -> D1Statement:
    # FTS rows share course_blocks.rowid: delete by rowid (an UNINDEXED id filter
    # scans the whole FTS table and burned the D1 free-tier read quota).
    sql = (
        "DELETE FROM course_blocks_fts WHERE rowid IN "
        f"(SELECT rowid FROM course_blocks WHERE id IN ({_marks(len(ids))}))"
    )
    return (sql, list(ids))


class IndexSync:
    """One incremental sync of a corpus (whole, or a single course) into D1 and Vectorize."""

    def __init__(
        self,
        cf: IndexBackend,
        docs: list[IndexedDocument],
        blocks: list[IndexedBlock],
        refs: list[Reference],
        *,
        skip_vectorize: bool,
        only_course: str | None,
        global_blocks: list[IndexedBlock] | None,
        allow_mass_deletion: bool,
    ) -> None:
        # The text sync is course-local. Vector capacity is shared by all courses.
        if only_course and global_blocks is None and not skip_vectorize:
            raise ValueError("Partial vector sync needs the global selection")
        self.cf, self.docs, self.blocks, self.refs = cf, docs, blocks, refs
        self._block_hashes = {b.id: b.content_hash for b in blocks}
        self.skip_vectorize, self.only_course, self.global_blocks = skip_vectorize, only_course, global_blocks
        self.allow_mass_deletion = allow_mass_deletion
        self._inventory: tuple[set[str], set[str]] | None = None
        self.now_ms = _now_ms()
        self.stats = {
            "docs_upserted": 0,
            "docs_skipped": 0,
            "docs_deleted": 0,
            "blocks_upserted": 0,
            "blocks_skipped": 0,
            "blocks_deleted": 0,
            "vectors_upserted": 0,
            "vectors_deleted": 0,
            "refs_updated": 0,
        }

    def run(self) -> dict[str, int]:
        existing_docs, existing_blocks, existing_block_docs = self._existing_hashes()
        removed_blocks = sorted(set(existing_blocks) - {b.id for b in self.blocks})
        self._check_deletions(len(removed_blocks), len(existing_blocks))
        if not self.skip_vectorize:
            self._checked_vector_inventory()
            if self._ensure_vector_format():
                existing_blocks = {key: (digest, 0) for key, (digest, _) in existing_blocks.items()}
        _ensure_fts_rowid_alignment(self.cf)
        changed, needing_vec = self._classify_blocks(existing_blocks)
        self._sync_documents_and_blocks(existing_docs, changed, removed_blocks, existing_block_docs)
        if not self.skip_vectorize:
            needing_vec = self._reconcile_vectors(needing_vec)
            for chunk in _batches(needing_vec, VECTOR_BATCH):
                submit_vector_blocks(self.cf, chunk)
                self.stats["vectors_upserted"] += len(chunk)
        # Only publish a global version after reconciling the entire semantic index.
        if not (self.skip_vectorize or self.only_course):
            self._publish_index_version()
        return self.stats

    def _check_deletions(self, removed: int, existing: int, kind: str = "indexed blocks") -> None:
        if self.allow_mass_deletion or removed <= max(MASS_DELETION_BLOCKS, existing * MASS_DELETION_SHARE):
            return
        raise MassDeletionError(
            f"The sync would delete {removed} of {existing} {kind}. Check the source directory; "
            "if the deletion is intended, pass --allow-mass-deletion"
        )

    def _ensure_vector_format(self) -> bool:
        """Mark every vector for replacement when the index holds vectors of another model or format."""
        rows = {
            row["key"]: json.loads(row["value_json"])
            for row in self.cf.d1_query(
                "SELECT key, value_json FROM service_config WHERE key IN (?, 'index_meta')",
                [VECTOR_FORMAT_MARKER],
            )
        }
        legacy_model = rows.get("index_meta", {}).get("embeddingModel", EMBEDDING_MODEL)
        stored = rows.get(VECTOR_FORMAT_MARKER, f"{legacy_model}/1")
        if stored != VECTOR_FORMAT:
            if self.only_course:
                raise RuntimeError(
                    f"The index holds vectors of {stored}, not {VECTOR_FORMAT}: run a full sync, "
                    "without --only-course"
                )
            # Settle the journal first: a late confirmation would mark an old vector as current.
            self._recover_pending_mutation([])
            self.cf.d1_batch(
                [
                    ("UPDATE course_blocks SET vectorized = 0 WHERE vectorized = 1", None),
                    (
                        f"{_UPSERT_CONFIG}(?, ?, ?)",
                        [VECTOR_FORMAT_MARKER, json.dumps(VECTOR_FORMAT), self.now_ms],
                    ),
                ]
            )
        elif VECTOR_FORMAT_MARKER not in rows:
            self.cf.d1_query(
                f"{_UPSERT_CONFIG}(?, ?, ?)", [VECTOR_FORMAT_MARKER, json.dumps(VECTOR_FORMAT), self.now_ms]
            )

        return stored != VECTOR_FORMAT

    def _existing_hashes(
        self,
    ) -> tuple[dict[str, str], dict[str, tuple[str, int]], dict[str, str]]:
        scope, params = ("", []) if not self.only_course else (" WHERE course = ?", [self.only_course])
        docs = self.cf.d1_query(f"SELECT id, content_hash FROM course_documents{scope}", params)
        blocks = self.cf.d1_query(
            f"SELECT id, course, doc_kind, doc_id, content_hash, vectorized FROM course_blocks{scope}", params
        )
        return (
            {r["id"]: r["content_hash"] for r in docs},
            {r["id"]: (r["content_hash"], int(r.get("vectorized") or 0)) for r in blocks},
            {r["id"]: f"{r['course']}:{r['doc_kind']}:{r['doc_id']}" for r in blocks},
        )

    def _doc_upsert_statement(self, doc: IndexedDocument) -> D1Statement:
        columns = _DOC_COLUMNS.split(", ")
        return (
            f"INSERT INTO course_documents ({_DOC_COLUMNS}) VALUES ({_marks(len(columns))}) "
            "ON CONFLICT(id) DO UPDATE SET " + ", ".join(f"{c}=excluded.{c}" for c in columns[1:]),
            [
                doc.id,
                doc.course,
                doc.doc_kind,
                doc.doc_id,
                doc.order_index,
                doc.title,
                doc.date,
                json.dumps(doc.outline, ensure_ascii=False),
                doc.body_tex,
                doc.content_hash,
                self.now_ms,
            ],
        )

    def _block_upsert_statements(self, blocks: Sequence[IndexedBlock]) -> list[D1Statement]:
        ids = [b.id for b in blocks]
        stmts: list[D1Statement] = [
            _fts_delete_statement(chunk) for chunk in _batches(ids, _BLOCK_DELETE_BATCH)
        ]
        for chunk in _batches(blocks, _BLOCK_UPSERT_BATCH):
            params: list[Any] = []
            for b in chunk:
                params.extend(
                    [
                        b.id,
                        b.course,
                        b.doc_kind,
                        b.doc_id,
                        b.doc_order,
                        b.block_order,
                        b.block_kind,
                        b.anchor_id,
                        b.section_id,
                        b.title,
                        b.statement_tex,
                        b.proof_tex,
                        b.lemmas,
                        b.content_hash,
                        self.now_ms,
                    ]
                )
            stmts.append(
                (
                    f"""INSERT INTO course_blocks
               (id, course, doc_kind, doc_id, doc_order, block_order, block_kind, anchor_id, section_id,
                title, statement_tex, proof_tex, lemmas, content_hash, vectorized, updated_at)
               VALUES {", ".join(["(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)"] * len(chunk))}
               ON CONFLICT(id) DO UPDATE SET
                 course=excluded.course, doc_kind=excluded.doc_kind, doc_id=excluded.doc_id,
                 doc_order=excluded.doc_order, block_order=excluded.block_order,
                 block_kind=excluded.block_kind, anchor_id=excluded.anchor_id,
                 section_id=excluded.section_id, title=excluded.title,
                 statement_tex=excluded.statement_tex, proof_tex=excluded.proof_tex,
                 lemmas=excluded.lemmas, content_hash=excluded.content_hash,
                 vectorized=0, updated_at=excluded.updated_at""",
                    params,
                )
            )
        stmts.extend(
            (f"{_FTS_INSERT_SELECT} WHERE id IN ({_marks(len(chunk))})", list(chunk))
            for chunk in _batches(ids, _BLOCK_DELETE_BATCH)
        )
        return stmts

    def _block_delete_statements(self, ids: Sequence[str]) -> list[D1Statement]:
        stmts: list[D1Statement] = []
        for chunk in _batches(ids, _BLOCK_DELETE_BATCH):
            batch_ids = list(chunk)
            marks = _marks(len(batch_ids))
            stmts.append(_fts_delete_statement(batch_ids))
            stmts.append(
                (
                    f"DELETE FROM block_references WHERE from_block_id IN ({marks}) OR to_block_id IN ({marks})",
                    batch_ids + batch_ids,
                )
            )
            stmts.append((f"DELETE FROM course_blocks WHERE id IN ({marks})", batch_ids))
        return stmts

    def _reference_statements(self, changed_ids: set[str]) -> tuple[list[D1Statement], int]:
        if not changed_ids:
            return [], 0
        stmts: list[D1Statement] = [
            (
                f"DELETE FROM block_references WHERE from_block_id IN ({_marks(len(chunk))})",
                list(chunk),
            )
            for chunk in _batches(sorted(changed_ids), _REFERENCE_DELETE_BATCH)
        ]
        # Include incoming refs to newly created/restored targets so a rollback after deleting a target
        # restores cross-document links even when the referencing document's own hash did not change.
        # Guard both endpoints (and the source hash) so an interruption between document batches never
        # leaves a dangling reference or links an outdated source version to a new target.
        affected_refs = list(
            dict.fromkeys((src, dst) for src, dst in self.refs if src in changed_ids or dst in changed_ids)
        )
        stmts.extend(
            (
                "WITH v(src, dst, src_hash) AS (VALUES "
                + ", ".join("(?, ?, ?)" for _ in chunk)
                + ") INSERT OR IGNORE INTO block_references (from_block_id, to_block_id, ref_kind) "
                "SELECT v.src, v.dst, 'ref' FROM v "
                "WHERE EXISTS ("
                "  SELECT 1 FROM course_blocks "
                "  WHERE id = v.src AND (v.src_hash IS NULL OR content_hash = v.src_hash)"
                ") AND EXISTS (SELECT 1 FROM course_blocks WHERE id = v.dst)",
                [value for src, dst in chunk for value in (src, dst, self._block_hashes.get(src))],
            )
            for chunk in _batches(affected_refs, _REFERENCE_INSERT_BATCH)
        )
        return stmts, len(affected_refs)

    def _sync_documents_and_blocks(
        self,
        existing_docs: dict[str, str],
        changed: list[IndexedBlock],
        removed_blocks: list[str],
        existing_block_docs: dict[str, str],
    ) -> None:
        """Apply each document's row, blocks, FTS entries and references in one atomic D1 batch."""
        changed_by_doc: dict[str, list[IndexedBlock]] = {}
        for b in changed:
            changed_by_doc.setdefault(f"{b.course}:{b.doc_kind}:{b.doc_id}", []).append(b)
        removed_by_doc: dict[str, list[str]] = {}
        for block_id in removed_blocks:
            removed_by_doc.setdefault(existing_block_docs[block_id], []).append(block_id)

        for d in self.docs:
            doc_changed = existing_docs.get(d.id) != d.content_hash
            upserts = changed_by_doc.pop(d.id, [])
            deletes = removed_by_doc.pop(d.id, [])
            if not (doc_changed or upserts or deletes):
                self.stats["docs_skipped"] += 1
                continue
            stmts: list[D1Statement] = []
            if doc_changed:
                stmts.append(self._doc_upsert_statement(d))
            ref_count = 0
            if upserts:
                stmts.extend(self._block_upsert_statements(upserts))
                ref_stmts, ref_count = self._reference_statements({b.id for b in upserts})
                stmts.extend(ref_stmts)
            if deletes:
                stmts.extend(self._block_delete_statements(deletes))
            self.cf.d1_batch(stmts)
            self.stats["docs_upserted" if doc_changed else "docs_skipped"] += 1
            self.stats["blocks_upserted"] += len(upserts)
            self.stats["blocks_deleted"] += len(deletes)
            self.stats["refs_updated"] += ref_count

        current_doc_ids = {d.id for d in self.docs}
        for old_doc_id in sorted(set(existing_docs) - current_doc_ids):
            deletes = removed_by_doc.pop(old_doc_id, [])
            stmts = [
                *self._block_delete_statements(deletes),
                ("DELETE FROM course_documents WHERE id = ?", [old_doc_id]),
            ]
            self.cf.d1_batch(stmts)
            self.stats["docs_deleted"] += 1
            self.stats["blocks_deleted"] += len(deletes)

        # Any orphan blocks whose document row is absent still get updated/deleted atomically.
        orphan_upserts = [b for group in changed_by_doc.values() for b in group]
        orphan_deletes = [block_id for group in removed_by_doc.values() for block_id in group]
        if orphan_upserts or orphan_deletes:
            ref_stmts, ref_count = self._reference_statements({b.id for b in orphan_upserts})
            self.cf.d1_batch(
                [
                    *self._block_upsert_statements(orphan_upserts),
                    *ref_stmts,
                    *self._block_delete_statements(orphan_deletes),
                ]
            )
            self.stats["blocks_upserted"] += len(orphan_upserts)
            self.stats["blocks_deleted"] += len(orphan_deletes)
            self.stats["refs_updated"] += ref_count

    def _classify_blocks(
        self, existing: dict[str, tuple[str, int]]
    ) -> tuple[list[IndexedBlock], list[IndexedBlock]]:
        """(blocks whose text changed, blocks that must be (re-)embedded)."""
        changed: list[IndexedBlock] = []
        needing_vec: list[IndexedBlock] = []
        wants_vector = not self.skip_vectorize
        for b in self.blocks:
            prev = existing.get(b.id)
            if prev and prev[0] == b.content_hash:
                self.stats["blocks_skipped"] += 1
                if wants_vector and b.vectorize_candidate and prev[1] == 0:
                    needing_vec.append(b)
                continue
            changed.append(b)
            if wants_vector and b.vectorize_candidate:
                needing_vec.append(b)
        return changed, needing_vec

    def _checked_vector_inventory(self) -> tuple[set[str], set[str]]:
        """Vectorize is global, including on a single-course sync."""
        if self._inventory is not None:
            return self._inventory
        inventory = self.cf.vector_ids()
        eligible = {
            b.id
            for b in (self.global_blocks if self.global_blocks is not None else self.blocks)
            if b.vectorize_candidate
        }
        self._check_deletions(len(inventory - eligible), len(inventory), "vectors")
        self._inventory = inventory, eligible
        return self._inventory

    def _reconcile_vectors(self, needing_vec: list[IndexedBlock]) -> list[IndexedBlock]:
        """Settle the journalled mutation, drop obsolete vectors, and return the blocks to embed."""
        needing_vec = self._recover_pending_mutation(needing_vec)
        # Recovering the journal may have changed the inventory since the preflight.
        inventory, eligible = self._checked_vector_inventory()
        obsolete = sorted(inventory - eligible)
        for chunk in _batches(obsolete, _VECTOR_DELETE_BATCH):
            ids = list(chunk)
            record_vector_mutation(
                self.cf, {"mutation_id": self.cf.vectorize_delete(ids), "action": "delete", "ids": ids}
            )
            self.stats["vectors_deleted"] += len(ids)
        # Recover missing vectors even if an old D1 flag still claims they exist.
        missing = eligible - inventory - {b.id for b in needing_vec}
        needing_vec.extend(b for b in self.blocks if b.id in missing)
        if self.only_course:
            # The deletions above are global, so are the additions that replace them.
            needing_vec.extend(self._other_course_blocks_to_restore(missing))
        return needing_vec

    def _recover_pending_mutation(self, needing_vec: list[IndexedBlock]) -> list[IndexedBlock]:
        rows = self.cf.d1_query(f"SELECT value_json FROM service_config WHERE key = '{_PENDING_KEY}'")
        if not rows:
            return needing_vec
        self._inventory = None
        pending: PendingMutation = json.loads(rows[0]["value_json"])
        try:
            finish_vector_mutation(self.cf, pending)
        except UnconfirmedMutationError:
            # A rejected/superseded write cannot be observed on any later retry.
            # Reassert a deletion for the affected IDs, journal its new mutation
            # before waiting, then rebuild eligible vectors from the current corpus.
            ids = pending["ids"] if pending["action"] == "delete" else [pair[0] for pair in pending["blocks"]]
            pending = {"action": "delete", "ids": ids, "mutation_id": self.cf.vectorize_delete(ids)}
            record_vector_mutation(self.cf, pending)
        if pending["action"] == "upsert":
            confirmed = dict(pending["blocks"])
            return [b for b in needing_vec if confirmed.get(b.id) != b.content_hash]
        deleted_ids = set(pending["ids"])
        queued_ids = {b.id for b in needing_vec}
        needing_vec.extend(
            b for b in self.blocks if b.vectorize_candidate and b.id in deleted_ids and b.id not in queued_ids
        )
        if self.only_course:
            needing_vec.extend(self._other_course_blocks_to_restore(deleted_ids))
        return needing_vec

    def _other_course_blocks_to_restore(self, affected: set[str]) -> list[IndexedBlock]:
        """Blocks of the other courses that need a vector and whose text in D1 is up to date."""
        others = [
            b
            for b in self.global_blocks or []
            if b.course != self.only_course and b.vectorize_candidate and b.id in affected
        ]
        stored = {
            row["id"]: row["content_hash"]
            for chunk in _batches(others, _BLOCK_READ_BATCH)
            for row in self.cf.d1_query(
                f"SELECT id, content_hash FROM course_blocks WHERE id IN ({_marks(len(chunk))})",
                [b.id for b in chunk],
            )
        }
        return [b for b in others if stored.get(b.id) == b.content_hash]

    def _publish_index_version(self) -> None:
        index_version = sha256_hex("|".join(sorted(f"{b.id}:{b.content_hash}" for b in self.blocks)))
        meta_json = json.dumps(
            {
                "indexVersion": index_version,
                "embeddingModel": EMBEDDING_MODEL,
                "chunkingVersion": CHUNKING_VERSION,
                "updatedAt": self.now_ms,
            }
        )
        self.cf.d1_query(
            """INSERT INTO service_config (key, value_json, updated_at)
               VALUES ('index_meta', ?, ?)
               ON CONFLICT(key) DO UPDATE SET value_json=excluded.value_json, updated_at=excluded.updated_at""",
            [meta_json, self.now_ms],
        )


def sync_to_cloudflare(
    cf: IndexBackend,
    docs: list[IndexedDocument],
    blocks: list[IndexedBlock],
    refs: list[Reference],
    skip_vectorize: bool = False,
    only_course: str | None = None,
    global_blocks: list[IndexedBlock] | None = None,
    allow_mass_deletion: bool = False,
) -> dict[str, int]:
    return IndexSync(
        cf,
        docs,
        blocks,
        refs,
        skip_vectorize=skip_vectorize,
        only_course=only_course,
        global_blocks=global_blocks,
        allow_mass_deletion=allow_mass_deletion,
    ).run()
