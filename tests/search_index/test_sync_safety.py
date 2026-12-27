"""The sync survives an interruption at any step and refuses to destroy the index."""

import json
import sys
import threading
from collections.abc import Iterator
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path
from typing import Any

import pytest

import export_search_index as esi
from search_index import cloudflare, corpus

from .fake_cloudflare import FakeBackend, InterruptedSyncError

ROOT = Path(__file__).resolve().parents[2]


def lemmas(texts: dict[str, str]) -> str:
    return "\n".join(
        f"::: {{.lemma #lem:{name}}}\n{text}\n\n::: proof\nДоказательство {name}.\n:::\n:::\n"
        for name, text in texts.items()
    )


def corpus_of(root: Path, texts: dict[str, str]) -> corpus.Corpus:
    folder = root / "notes/algebra"
    folder.mkdir(parents=True, exist_ok=True)
    (folder / "lecture.md").write_text(lemmas(texts), encoding="utf-8")
    return corpus.collect_corpus(root)


def stored(cf: FakeBackend) -> dict[str, list[tuple[Any, ...]]]:
    queries = {
        "blocks": "SELECT id, statement_tex, content_hash, vectorized FROM course_blocks ORDER BY id",
        "fts": "SELECT b.id, f.statement_tex FROM course_blocks_fts f LEFT JOIN course_blocks b "
        "ON b.rowid = f.rowid ORDER BY b.id",
        "references": "SELECT from_block_id, to_block_id FROM block_references ORDER BY 1, 2",
        "documents": "SELECT id, content_hash FROM course_documents",
    }
    rows = {name: [tuple(r) for r in cf.db.execute(sql)] for name, sql in queries.items()}
    return {**rows, "vectors": sorted((v,) for v in cf.vectors)}


def assert_d1_consistent(cf: FakeBackend, *corpora: corpus.Corpus) -> None:
    """Immediately after an interruption every document and reference is whole and comes from one of `corpora`."""
    blocks = {
        r["id"]: (r["statement_tex"], r["content_hash"])
        for r in cf.db.execute("SELECT id, statement_tex, content_hash FROM course_blocks")
    }
    assert all(digest != "" for _, digest in blocks.values()), "empty content_hash exposed mid-sync"
    fts = [
        (r["id"], r["statement_tex"], r["block_id"])
        for r in cf.db.execute(
            "SELECT f.id, f.statement_tex, b.id AS block_id "
            "FROM course_blocks_fts f LEFT JOIN course_blocks b ON b.rowid = f.rowid"
        )
    ]
    assert len(fts) == len(blocks), "course_blocks_fts count diverges from course_blocks"
    assert all(
        block_id == fts_id and fts_id in blocks and blocks[fts_id][0] == text
        for fts_id, text, block_id in fts
    ), "course_blocks_fts text/rowid diverges from course_blocks"
    dangling = cf.db.execute(
        "SELECT 1 FROM block_references "
        "WHERE from_block_id NOT IN (SELECT id FROM course_blocks) "
        "   OR to_block_id NOT IN (SELECT id FROM course_blocks)"
    ).fetchall()
    assert dangling == [], "dangling block_references exposed mid-sync"
    # A reference belongs to a version of its source: an old text must not get the links of the new one.
    allowed_refs = {
        (src, block.content_hash, dst)
        for _, corpus_blocks, refs in corpora
        for block in corpus_blocks
        for src, dst in refs
        if src == block.id
    }
    stored_refs = {
        (r["from_block_id"], blocks[r["from_block_id"]][1], r["to_block_id"])
        for r in cf.db.execute("SELECT from_block_id, to_block_id FROM block_references")
    }
    assert stored_refs <= allowed_refs, "a reference does not match the stored version of its source"
    allowed_doc_states = {
        (
            doc.content_hash,
            tuple(
                sorted(
                    (b.id, b.statement_tex)
                    for b in corpus_blocks
                    if (b.course, b.doc_kind, b.doc_id) == (doc.course, doc.doc_kind, doc.doc_id)
                )
            ),
        )
        for docs, corpus_blocks, _ in corpora
        for doc in docs
    }
    for doc in cf.db.execute("SELECT id, course, doc_kind, doc_id, content_hash FROM course_documents"):
        doc_blocks = tuple(
            (r["id"], r["statement_tex"])
            for r in cf.db.execute(
                "SELECT id, statement_tex FROM course_blocks "
                "WHERE course = ? AND doc_kind = ? AND doc_id = ? ORDER BY id",
                [doc["course"], doc["doc_kind"], doc["doc_id"]],
            )
        )
        assert (doc["content_hash"], doc_blocks) in allowed_doc_states


BEFORE = {"x": "Лемма по [-@lem:y].", "y": "Свойство."}


@pytest.mark.parametrize(
    "after",
    [{"x": "Другая лемма по [-@lem:y].", "y": "Свойство."}, {"x": "Лемма по [-@lem:y]."}, {"y": "Свойство."}],
    ids=["edited", "target deleted", "source deleted"],
)
@pytest.mark.parametrize("retried", ["after", "before"])
def test_a_sync_interrupted_at_any_write_is_repaired_by_the_next_one(
    tmp_path: Path, after: dict[str, str], retried: str
) -> None:
    old, new = corpus_of(tmp_path, BEFORE), corpus_of(tmp_path, after)
    target = new if retried == "after" else old
    clean = FakeBackend()
    cloudflare.sync_to_cloudflare(clean, *target)
    for writes in range(100):
        cf = FakeBackend()
        cloudflare.sync_to_cloudflare(cf, *old)
        cf.writes_left = writes
        try:
            cloudflare.sync_to_cloudflare(cf, *new)
        except InterruptedSyncError as step:
            assert_d1_consistent(cf, old, new)
            cf.writes_left = None
            cloudflare.sync_to_cloudflare(cf, *target)
            assert stored(cf) == stored(clean), f"interrupted before: {step}"
        else:
            assert writes >= 3
            return
    pytest.fail("the sync never finished")


def multi_doc_corpus(root: Path, files: dict[str, dict[str, str]]) -> corpus.Corpus:
    folder = root / "notes/algebra"
    if folder.exists():
        for existing in folder.glob("*.md"):
            existing.unlink()
    folder.mkdir(parents=True, exist_ok=True)
    for filename, blocks in files.items():
        (folder / f"{filename}.md").write_text(lemmas(blocks), encoding="utf-8")
    return corpus.collect_corpus(root)


@pytest.mark.parametrize(
    ("before_files", "after_files"),
    [
        # Target in 01 deleted while 02 references it (01 commits before 02).
        (
            {"01_a": {"y": "Свойство."}, "02_b": {"x": "Лемма по [-@lem:y]."}},
            {"01_a": {"z": "Другая лемма."}, "02_b": {"x": "Лемма без ссылки."}},
        ),
        # Target in 02 deleted while 01 references it (01 commits before 02).
        (
            {"01_a": {"x": "Лемма по [-@lem:y]."}, "02_b": {"y": "Свойство."}},
            {"01_a": {"x": "Лемма без ссылки."}, "02_b": {"z": "Другая лемма."}},
        ),
        # Target added in 02 while 01 adds a reference to it (01 commits before 02: must not dangle).
        (
            {"01_a": {"x": "Лемма без ссылки."}, "02_b": {"z": "Другая лемма."}},
            {"01_a": {"x": "Лемма по [-@lem:y]."}, "02_b": {"y": "Свойство."}},
        ),
        # Target added in 01 while 02 adds a reference to it (01 commits before 02: must not link old 02).
        (
            {"01_a": {"z": "Другая лемма."}, "02_b": {"x": "Лемма без ссылки."}},
            {"01_a": {"y": "Свойство."}, "02_b": {"x": "Лемма по [-@lem:y]."}},
        ),
    ],
    ids=["delete-01-ref-from-02", "delete-02-ref-from-01", "add-02-ref-from-01", "add-01-ref-from-02"],
)
@pytest.mark.parametrize("retried", ["after", "before"])
def test_cross_document_references_survive_interruption_and_rollback(
    tmp_path: Path,
    before_files: dict[str, dict[str, str]],
    after_files: dict[str, dict[str, str]],
    retried: str,
) -> None:
    old = multi_doc_corpus(tmp_path / "old", before_files)
    new = multi_doc_corpus(tmp_path / "new", after_files)
    target = new if retried == "after" else old
    clean = FakeBackend()
    cloudflare.sync_to_cloudflare(clean, *target)
    for writes in range(100):
        cf = FakeBackend()
        cloudflare.sync_to_cloudflare(cf, *old)
        cf.writes_left = writes
        try:
            cloudflare.sync_to_cloudflare(cf, *new)
        except InterruptedSyncError as step:
            assert_d1_consistent(cf, old, new)
            cf.writes_left = None
            cloudflare.sync_to_cloudflare(cf, *target)
            assert stored(cf) == stored(clean), f"interrupted before: {step}"
        else:
            assert writes >= 4
            return
    pytest.fail("the sync never finished")


def test_a_reference_between_documents_is_counted_once(tmp_path: Path) -> None:
    source = multi_doc_corpus(tmp_path, {"01_a": {"y": "Свойство."}, "02_b": {"x": "Лемма по [-@lem:y]."}})
    cf = FakeBackend()
    stats = cloudflare.sync_to_cloudflare(cf, *source)
    assert len(stored(cf)["references"]) == 1
    assert stats["refs_affected"] == 1


def test_a_new_vector_format_embeds_every_block_again(tmp_path: Path, monkeypatch: Any) -> None:
    source = corpus_of(tmp_path, BEFORE)
    cf = FakeBackend()
    cloudflare.sync_to_cloudflare(cf, *source)
    assert len(cf.embedded) == 2
    # An index made before the marker existed holds format 1 of the same model.
    cf.db.execute("DELETE FROM service_config WHERE key = 'vector_format'")
    cloudflare.sync_to_cloudflare(cf, *source)
    assert len(cf.embedded) == 2

    monkeypatch.setattr(cloudflare, "VECTOR_FORMAT", "new-model/1")
    with pytest.raises(RuntimeError, match="full sync"):
        cloudflare.sync_to_cloudflare(cf, *source, only_course="algebra", global_blocks=source[1])
    # A mutation still pending from the old format must not pass for a new vector.
    pending = {
        "action": "upsert",
        "mutation_id": "change",
        "blocks": [[b.id, b.content_hash] for b in source[1]],
    }
    cf.db.execute(
        "INSERT INTO service_config VALUES ('pending_vector_mutation', ?, 0)", [json.dumps(pending)]
    )
    cloudflare.sync_to_cloudflare(cf, *source)
    assert len(cf.embedded) == 4
    cloudflare.sync_to_cloudflare(cf, *source)
    assert len(cf.embedded) == 4


def test_a_mass_deletion_needs_a_confirmation(tmp_path: Path) -> None:
    many = corpus_of(tmp_path, {f"l{i}": f"Лемма {i}." for i in range(80)})
    few = corpus_of(tmp_path, {f"l{i}": f"Лемма {i}." for i in range(20)})
    cf = FakeBackend()
    cloudflare.sync_to_cloudflare(cf, *many)
    before = stored(cf)
    with pytest.raises(cloudflare.MassDeletionError, match="60 of 80"):
        cloudflare.sync_to_cloudflare(cf, *few)
    assert stored(cf) == before
    assert cloudflare.sync_to_cloudflare(cf, *few, allow_mass_deletion=True)["blocks_deleted"] == 60


def content_copy(root: Path) -> None:
    for path in [
        "notes/algebra/a.md",
        "theory/algebra.md",
        "prep/algebra/kr1.md",
        "pud/algebra.yaml",
        "extra/vvpi/a.md",
    ]:
        (root / path).parent.mkdir(parents=True, exist_ok=True)
        (root / path).write_text("", encoding="utf-8")
    (root / "legal").mkdir()
    manifest = (ROOT / "content/legal/manifest.yaml").read_text(encoding="utf-8")
    (root / "legal/manifest.yaml").write_text(manifest, encoding="utf-8")
    for path in (ROOT / "content/legal").glob("*.md"):
        (root / "legal" / path.name).write_text("", encoding="utf-8")


@pytest.mark.parametrize(
    "lost",
    [
        "",
        "notes/algebra/a.md",
        "theory/algebra.md",
        "prep/algebra/kr1.md",
        "pud/algebra.yaml",
        "extra/vvpi/a.md",
        "legal/pud.md",
    ],
)
def test_an_incomplete_source_is_not_synced(tmp_path: Path, monkeypatch: Any, lost: str) -> None:
    root = tmp_path / "content"
    if lost:
        content_copy(root)
        assert corpus.missing_sources(root) == []
        (root / lost).unlink()
    monkeypatch.setattr(esi, "_cloudflare_client", lambda: pytest.fail("reached Cloudflare"))
    monkeypatch.setattr(sys, "argv", ["export_search_index", "--root", str(root), "--sync-remote"])
    with pytest.raises(SystemExit, match="not a full copy"):
        esi.main()


@pytest.mark.parametrize(
    "result", [[], None, [{"results": []}], [{"success": False}], [{"success": True}, {"success": True}]]
)
def test_an_unconfirmed_d1_statement_is_an_error(monkeypatch: Any, result: Any) -> None:
    client = cloudflare.CloudflareClient("account", "token", "db", "index")
    monkeypatch.setattr(client, "_req", lambda *_args: {"success": True, "result": result})
    with pytest.raises(RuntimeError, match="did not confirm"):
        client.d1_query("INSERT INTO course_blocks_fts (id) VALUES ('a')")


@pytest.mark.parametrize(
    "result",
    [
        [],
        None,
        [{"success": True}],
        [{"success": True}, {"success": False}],
        [{"success": True}, {"results": []}],
    ],
)
def test_an_unconfirmed_d1_batch_is_an_error(monkeypatch: Any, result: Any) -> None:
    client = cloudflare.CloudflareClient("account", "token", "db", "index")
    sent: list[dict[str, Any]] = []

    def fake_req(_method: str, _path: str, body: dict[str, Any]) -> dict[str, Any]:
        sent.append(body)
        return {"success": True, "result": result}

    monkeypatch.setattr(client, "_req", fake_req)
    with pytest.raises(RuntimeError, match="did not confirm the batch"):
        client.d1_batch([("DELETE FROM course_blocks_fts", None), ("SELECT ?", ["a"])])
    assert sent == [
        {"batch": [{"sql": "DELETE FROM course_blocks_fts"}, {"sql": "SELECT ?", "params": ["a"]}]}
    ]


@pytest.fixture
def server() -> Iterator[tuple[str, list[str]]]:
    """A server that redirects /start to /elsewhere and answers anything else with a long error page."""
    seen: list[str] = []

    class Handler(BaseHTTPRequestHandler):
        def do_GET(self) -> None:
            seen.append(self.path)
            self.send_response(302 if self.path == "/start" else 400)
            self.send_header("Location", "/elsewhere")
            self.end_headers()
            self.wfile.write(b"x" * 5000)

        def log_message(self, format: str, *args: Any) -> None:
            pass

    httpd = HTTPServer(("127.0.0.1", 0), Handler)
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    yield f"http://127.0.0.1:{httpd.server_port}", seen
    httpd.shutdown()
    httpd.server_close()


def test_the_token_does_not_follow_a_redirect(server: tuple[str, list[str]]) -> None:
    client = cloudflare.CloudflareClient("account", "token", "db", "index")
    client.base, seen = server
    with pytest.raises(RuntimeError, match="HTTP 302"):
        client._req("GET", "/start")
    assert seen == ["/start"]


def test_an_error_page_is_shortened_in_the_log(server: tuple[str, list[str]]) -> None:
    client = cloudflare.CloudflareClient("account", "token", "db", "index")
    client.base, _ = server
    with pytest.raises(RuntimeError, match="HTTP 400") as error:
        client._req("GET", "/other")
    assert len(str(error.value)) < 1000


@pytest.mark.parametrize("partial", [True, False])
def test_deletion_guard_precedes_all_writes(tmp_path, monkeypatch, partial):
    few = corpus_of(tmp_path, {f"a{i}": f"Лемма {i}." for i in range(20)})
    folder = tmp_path / "notes/calculus"
    folder.mkdir()
    (folder / "lecture.md").write_text(lemmas({f"b{i}": f"Другая лемма {i}." for i in range(60)}))
    cf = FakeBackend()
    cloudflare.sync_to_cloudflare(cf, *corpus.collect_corpus(tmp_path))
    before = stored(cf)
    assert len(cf.vectors) == 80
    if not partial:
        monkeypatch.setattr(cloudflare, "VECTOR_FORMAT", "new-model/1")
    cf.sql.clear()
    with pytest.raises(cloudflare.MassDeletionError, match="60 of 80"):
        cloudflare.sync_to_cloudflare(
            cf, *few, only_course="algebra" if partial else None, global_blocks=few[1]
        )
    assert stored(cf) == before
    assert all(sql.startswith("SELECT") for sql in cf.sql)


def test_same_hash_of_an_older_model_does_not_confirm_an_upsert(monkeypatch):
    client = cloudflare.CloudflareClient("account", "token", "db", "index")
    monkeypatch.setattr(client, "_req", lambda *_args: {"result": {"processedUpToMutation": "old"}})
    rows = iter(["old/1", "new/1"])

    def lookup(ids):
        return [{"id": "a", "metadata": {"content_hash": "same", "vector_format": next(rows)}}]

    monkeypatch.setattr(client, "_vectors_by_ids", lookup)
    delays = []
    monkeypatch.setattr(cloudflare.time, "sleep", delays.append)
    client.wait_for_mutation(
        {"action": "upsert", "mutation_id": "new", "blocks": [["a", "same"]], "vector_format": "new/1"}
    )
    assert delays == [2]


def test_unversioned_mutation_needs_the_actual_marker(monkeypatch):
    client = cloudflare.CloudflareClient("account", "token", "db", "index")
    markers = iter(["old", "new"])
    monkeypatch.setattr(client, "_req", lambda *_args: {"result": {"processedUpToMutation": next(markers)}})
    monkeypatch.setattr(
        client, "_vectors_by_ids", lambda _ids: [{"id": "a", "metadata": {"content_hash": "same"}}]
    )
    delays = []
    monkeypatch.setattr(cloudflare.time, "sleep", delays.append)
    client.wait_for_mutation({"action": "upsert", "mutation_id": "new", "blocks": [["a", "same"]]})
    assert delays == [2]


def test_inventory_is_only_read_once_without_a_pending_mutation(tmp_path, monkeypatch):
    cf = FakeBackend()
    calls = []

    def inventory():
        calls.append(1)
        return set(cf.vectors)

    monkeypatch.setattr(cf, "vector_ids", inventory)
    cloudflare.sync_to_cloudflare(cf, *corpus_of(tmp_path, BEFORE))
    assert len(calls) == 1
