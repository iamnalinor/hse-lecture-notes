import io
import json
import sqlite3
import subprocess
import sys
import time
import urllib.error
import urllib.request
from email.message import Message
from pathlib import Path
from typing import Any

import pytest

import export_search_index as esi
from search_index import cloudflare, corpus, stemmer

ROOT = Path(__file__).resolve().parents[2]


def test_python_ts_stemmer_parity() -> None:
    words = [
        "делимости",
        "делимость",
        "простыми",
        "простых",
        "теорема",
        "теоремы",
        "арифметики",
        "доказательство",
        "матрицами",
        "индукцией",
        "непрерывность",
        "определением",
    ]
    py_stems = [stemmer.stem_russian_word(w) for w in words]

    # Invoke backend/src/stemmer.ts via bun to guarantee 100% parity
    js_code = (
        "import { stemRussianWord } from './backend/src/stemmer.ts';\n"
        f"const words = {words!r};\n"
        "console.log(JSON.stringify(words.map(stemRussianWord)));\n"
    )
    proc = subprocess.run(
        ["bun", "-e", js_code],
        cwd=ROOT,
        capture_output=True,
        text=True,
        check=True,
    )
    ts_stems = json.loads(proc.stdout)
    assert py_stems == ts_stems


def test_parse_markdown_document_merges_proofs_and_extracts_refs(tmp_path: Path) -> None:
    md = tmp_path / "07_oct16_primes.md"
    md.write_text(
        """---
course: discrete
lecture: 7
date: 2026-10-16
title: Простые числа
---

# Теория

## Основная теорема {#sec:lec07:fta}

Вводный абзац секции с достаточным количеством текста, чтобы секция попала в поисковый индекс и содержала контекст.

::: {.theorem #thm:lec07:fta title="Основная теорема арифметики"}
Всякое $n \\ge 2$ раскладывается на простые по [лемме](#lem:lec07:euclid).

::: {.proof}
Доказательство по сильной индукции.
:::
:::
""",
        encoding="utf-8",
    )

    doc, blocks, refs = corpus.parse_markdown_document(md, "lecture", "discrete", "07_oct16_primes")
    assert doc.id == "discrete:lecture:07_oct16_primes"
    assert doc.order_index == 7
    assert doc.title == "Простые числа"

    thm = next(b for b in blocks if b.id == "thm:lec07:fta")
    assert thm.block_kind == "theorem"
    assert "Доказательство по сильной индукции." in thm.proof_tex
    assert ("thm:lec07:fta", "lem:lec07:euclid") in refs


def test_collect_corpus_respects_vectorize_free_budget() -> None:
    docs, blocks, refs = corpus.collect_corpus(ROOT / "content")
    assert len(docs) > 20
    assert len(blocks) > 500
    assert len(refs) > 50
    powerset = next(b for b in blocks if b.anchor_id == "lem:lec19:powerset")
    assert r"\mathbf{2}" in powerset.title
    assert powerset.proof_tex
    assert next(b for b in blocks if b.anchor_id == "prob:kr1:branch").proof_tex
    vec_selected = sum(1 for b in blocks if b.vectorize_candidate)
    assert vec_selected <= esi.VECTORIZE_FREE_MAX_VECTORS
    assert vec_selected * 1024 < 5_000_000


@pytest.mark.parametrize("count", [1, 2, 3])
def test_strict_export_reports_blocks_left_out_of_semantic_search(tmp_path, monkeypatch, capsys, count):
    course = tmp_path / "notes" / "algebra"
    course.mkdir(parents=True)
    (course / "lecture.md").write_text(
        "".join(f"::: {{.lemma #lem:{i}}}\nЛемма.\n:::\n" for i in range(count))
    )
    monkeypatch.setattr(esi, "VECTORIZE_FREE_MAX_VECTORS", 2)
    command = ["export_search_index", "--root", str(tmp_path), "--dry-run"]
    monkeypatch.setattr(sys, "argv", command)
    esi.main()
    summary = json.loads(capsys.readouterr().out)
    assert summary["blocks"] == count
    assert summary["vectorize_selected"] == min(count, 2)
    assert summary["vectorize_omitted"] == max(0, count - 2)

    monkeypatch.setattr(sys, "argv", [*command, "--fail-on-vectorize-overflow"])
    if count <= 2:
        esi.main()
    else:
        with pytest.raises(SystemExit) as error:
            esi.main()
        assert error.value.code == 2


def test_partial_sync_preserves_course_ids_proofs_references_and_vector_budget(tmp_path: Path) -> None:
    for course in ["algebra", "discrete"]:
        folder = tmp_path / "notes" / course
        folder.mkdir(parents=True)
        (folder / "lecture.md").write_text(
            "# 1. Свойства чисел\n\n"
            '::: {.lemma #lem:same title="Лемма"}\nЛемма.\n:::\n\n'
            "::: proof\nДоказательство.\n:::\n\n"
            "::: {.problem #prob:same}\nПримените [лемму](#lem:same).\n"
            "::: solution\nРешение.\n:::\n:::\n"
        )
    docs, full, refs = corpus.collect_corpus(tmp_path, max_vectorize=1)
    _, subset, subset_refs = corpus.collect_corpus(tmp_path, "discrete", max_vectorize=1)
    assert subset == [b for b in full if b.course == "discrete"]
    assert len({b.id for b in full}) == 4
    assert all(b.section_id == docs[0].outline[0]["id"] == "свойства-чисел" for b in full)
    lemma, problem = subset
    assert lemma.proof_tex == "Доказательство."
    assert problem.proof_tex == "Решение."
    assert subset_refs == [(problem.id, lemma.id)]
    assert set(subset_refs) <= set(refs)


def test_blocks_covered_elsewhere_stay_full_text_only(tmp_path: Path) -> None:
    (tmp_path / "notes" / "algebra").mkdir(parents=True)
    (tmp_path / "theory").mkdir()
    (tmp_path / "prep" / "algebra").mkdir(parents=True)
    long_text = "Подробный рассказ о содержании лекции. " * 10
    (tmp_path / "notes" / "algebra" / "lecture.md").write_text(
        f"# Контекст\n\n{long_text}\n\n# Теория\n\n{long_text}\n\n"
        "::: {.lemma #lem:lec01:a-2}\nЛемма.\n:::\n\n"
        f"::: {{.problem #prob:lec01:a}}\nЗадача.\n:::\n\n# Итоги\n\n{long_text}\n"
    )
    (tmp_path / "prep" / "algebra" / "kr1.md").write_text(
        f"# Разбор\n\n{long_text}\n\n## Что нужно знать\n\n{long_text}\n\n"
        '::: {.lemma ref="lem:lec01:a-2"}\nЛемма.\n:::\n'
    )
    (tmp_path / "theory" / "algebra.md").write_text(
        '::: {.lemma ref="lem:lec01:a-2"}\nЛемма.\n:::\n\n'
        '::: {.lemma ref="lem:lec01:a-2"}\nЛемма еще раз.\n:::\n\n'
        '::: {.lemma ref="lem:lec09:gone"}\nНет в лекциях.\n:::\n'
    )
    _, blocks, _ = corpus.collect_corpus(tmp_path)
    selected = {
        (b.doc_kind, b.title if b.block_kind == "section" else b.anchor_id)
        for b in blocks
        if b.vectorize_candidate
    }
    assert selected == {
        ("lecture", "Теория"),
        ("lecture", "lem:lec01:a-2"),
        ("prep", "Разбор"),
        ("theory", "reg-lem:lec09:gone"),
    }
    assert len(blocks) == 11
    assert all(b.vectorize_eligible == b.vectorize_candidate for b in blocks)


class FakeBackend:
    """In-memory D1 (SQLite with the real migrations) and Vectorize for sync tests."""

    def __init__(self, fail_first_fts_insert: bool = False) -> None:
        self.db = sqlite3.connect(":memory:")
        self.db.row_factory = sqlite3.Row
        for name in sorted((ROOT / "backend/migrations").glob("*.sql")):
            self.db.executescript(name.read_text())
        self.fail_fts = fail_first_fts_insert
        self.vectors: set[str] = set()
        self.sql: list[str] = []

    def d1_query(self, sql: str, params: list[Any] | None = None) -> list[dict[str, Any]]:
        self.sql.append(" ".join(sql.split()))
        if self.fail_fts and "INSERT INTO course_blocks_fts" in sql:
            self.fail_fts = False
            raise RuntimeError("FTS unavailable")
        return [dict(r) for r in self.db.execute(sql, params or [])]

    def embed_texts(self, texts: list[str]) -> list[list[float]]:
        return [[0.1] for _ in texts]

    def vector_ids(self) -> set[str]:
        return set(self.vectors)

    def wait_for_mutation(self, pending: dict[str, Any]) -> None:
        assert pending["mutation_id"] == "change"

    def vectorize_upsert(self, vectors: list[dict[str, Any]]) -> str:
        assert all(
            set(v["metadata"]) == {"course", "doc_kind", "block_kind", "content_hash"} for v in vectors
        )
        self.vectors.update(v["id"] for v in vectors)
        return "change"

    def vectorize_delete(self, ids: list[str]) -> str:
        self.vectors.difference_update(ids)
        return "change"


def test_sync_recovers_fts_and_vector_deletions(tmp_path: Path) -> None:
    course = tmp_path / "notes/algebra"
    course.mkdir(parents=True)
    path = course / "lecture.md"
    path.write_text("::: {.lemma #lem:x}\nСвойство.\n:::\n")
    docs, blocks, refs = corpus.collect_corpus(tmp_path)
    cf = FakeBackend(fail_first_fts_insert=True)
    with pytest.raises(RuntimeError, match="FTS unavailable"):
        cloudflare.sync_to_cloudflare(cf, docs, blocks, refs)
    confirm = cf.wait_for_mutation

    def timeout(pending: dict[str, Any]) -> None:
        raise RuntimeError("not confirmed")

    cf.wait_for_mutation = timeout
    with pytest.raises(RuntimeError, match="not confirmed"):
        cloudflare.sync_to_cloudflare(cf, docs, blocks, refs)
    assert cf.db.execute("SELECT vectorized FROM course_blocks").fetchone()[0] == 0
    assert cf.db.execute("SELECT count(*) FROM service_config WHERE key='index_meta'").fetchone()[0] == 0
    cf.wait_for_mutation = confirm
    assert cloudflare.sync_to_cloudflare(cf, docs, blocks, refs)["vectors_upserted"] == 0
    assert cf.db.execute("SELECT vectorized FROM course_blocks").fetchone()[0] == 1
    assert cf.db.execute("SELECT count(*) FROM course_blocks_fts").fetchone()[0] == 1
    assert cf.vectors == {blocks[0].id}
    # Old-format or failed pending upsert: an advanced marker and stale payload
    # must lead to a new confirmed mutation, even with the same text in D1.
    cf.db.execute(
        "INSERT INTO service_config VALUES ('pending_vector_mutation', ?, 0)",
        [
            json.dumps(
                {
                    "action": "upsert",
                    "mutation_id": "lost",
                    "blocks": [[blocks[0].id, blocks[0].content_hash]],
                }
            )
        ],
    )

    def lost_marker(pending):
        if pending["mutation_id"] == "lost":
            raise cloudflare.UnconfirmedMutationError("never applied")
        confirm(pending)

    cf.wait_for_mutation = lost_marker
    assert cloudflare.sync_to_cloudflare(cf, docs, blocks, refs)["vectors_upserted"] == 1
    assert cf.db.execute("SELECT vectorized FROM course_blocks").fetchone()[0] == 1
    path.unlink()
    cloudflare.sync_to_cloudflare(cf, [], [], [], skip_vectorize=True)
    cloudflare.sync_to_cloudflare(cf, [], [], [])
    assert not cf.vectors
    assert cf.db.execute("SELECT count(*) FROM course_blocks_fts").fetchone()[0] == 0

    # A newly prioritized block can displace a vector from a different course.
    path.write_text("::: {.remark #rem:x}\nСвойство.\n:::\n")
    initial = corpus.collect_corpus(tmp_path, max_vectorize=1)
    cloudflare.sync_to_cloudflare(cf, *initial)
    other = tmp_path / "notes/discrete"
    other.mkdir(parents=True)
    (other / "lecture.md").write_text("::: {.theorem #thm:y}\nТеорема.\n:::\n")
    full = corpus.collect_corpus(tmp_path, max_vectorize=1)
    scoped = corpus.scope_corpus(*full, "discrete")
    cloudflare.sync_to_cloudflare(cf, *scoped, only_course="discrete", global_blocks=full[1])
    assert cf.vectors == {b.id for b in full[1] if b.block_kind == "theorem"}
    assert cf.db.execute("SELECT COUNT(*) FROM course_blocks WHERE course = 'algebra'").fetchone()[0] == 1


def test_new_vector_rules_rewrite_no_text_and_one_course_sync_settles_them(
    tmp_path: Path, monkeypatch
) -> None:
    for course in ["algebra", "discrete"]:
        folder = tmp_path / "notes" / course
        folder.mkdir(parents=True)
        (folder / "lecture.md").write_text(
            "::: {.lemma #lem:a}\nЛемма.\n:::\n\n::: {.problem #prob:a}\nЗадача.\n:::\n"
        )
    cf = FakeBackend()
    monkeypatch.setattr(corpus, "FULL_TEXT_ONLY_KINDS", frozenset({"lemma"}))
    before = corpus.collect_corpus(tmp_path)
    cloudflare.sync_to_cloudflare(cf, *before)
    assert cf.vectors == {b.id for b in before[1] if b.block_kind == "problem"}

    monkeypatch.setattr(corpus, "FULL_TEXT_ONLY_KINDS", frozenset({"problem"}))
    after = corpus.collect_corpus(tmp_path)
    scoped = corpus.scope_corpus(*after, "algebra")
    stats = cloudflare.sync_to_cloudflare(cf, *scoped, only_course="algebra", global_blocks=after[1])
    assert cf.vectors == {b.id for b in after[1] if b.block_kind == "lemma"}
    assert stats["blocks_upserted"] == 0
    assert (stats["vectors_deleted"], stats["vectors_upserted"]) == (2, 2)
    assert cf.db.execute("SELECT count(*) FROM course_blocks_fts").fetchone()[0] == 4
    assert cloudflare.sync_to_cloudflare(cf, *after)["vectors_upserted"] == 0


HASHED_LECTURE = (
    f"# Теория\n\n{'Рассказ о лемме. ' * 10}\n\n"
    "::: {.lemma #lem:a}\nЛемма.\n:::\n\n::: {.problem #prob:a}\nПримените [-@lem:a].\n:::\n"
)
HASHES = {
    "lem:a": "614749c0b14971f0",
    "prob:a": "4935f2971ad5fcef",
    "теория": "d2a6276eb73d6ecb",
    "reg-lem:a": "742dcba8877914dd",
}


def test_block_hashes_are_stable(tmp_path: Path) -> None:
    """A new value of an unchanged block makes the next sync rewrite and embed the whole corpus."""
    (tmp_path / "notes" / "algebra").mkdir(parents=True)
    (tmp_path / "theory").mkdir()
    (tmp_path / "notes" / "algebra" / "lecture.md").write_text(HASHED_LECTURE)
    (tmp_path / "theory" / "algebra.md").write_text('::: {.lemma ref="lem:a"}\nЛемма.\n:::\n')
    for limit in [1, 100]:
        _, blocks, _ = corpus.collect_corpus(tmp_path, max_vectorize=limit)
        assert {b.anchor_id: b.content_hash[:16] for b in blocks} == HASHES


def test_vectorize_confirmation_checks_actual_hashes_and_deletions(monkeypatch):
    cf = cloudflare.CloudflareClient("account", "token", "db", "index")
    rows = []

    def request(method, path, body=None):
        if path.endswith("/info"):
            return {"result": {"processedUpToMutation": "unrelated"}}
        assert method == "POST" and body == {"ids": ["a", "b"]}
        if path.endswith("/delete_by_ids"):
            return {"result": {"mutationId": "delete"}}
        assert path.endswith("/get_by_ids")
        return {"result": rows.pop(0)}

    monkeypatch.setattr(cf, "_req", request)
    monkeypatch.setattr(time, "sleep", lambda _: None)
    good = [{"id": "b", "metadata": {"content_hash": "2"}}, {"id": "a", "metadata": {"content_hash": "1"}}]
    rows.extend([good[:1], [{"id": "a"}, good[0]], good])
    cf.wait_for_mutation({"action": "upsert", "mutation_id": "upsert", "blocks": [["a", "1"], ["b", "2"]]})
    assert not rows
    rows.extend([good[:1], []])
    cf.wait_for_mutation(
        {"action": "delete", "mutation_id": cf.vectorize_delete(["a", "b"]), "ids": ["a", "b"]}
    )
    assert not rows


def test_ambiguous_post_failure_is_not_replayed(monkeypatch):
    client = cloudflare.CloudflareClient("account", "token", "db", "index")
    writes = []

    def ambiguous_response(req, timeout):
        writes.append(req.data)
        raise urllib.error.HTTPError(req.full_url, 503, "ambiguous", Message(), io.BytesIO(b""))

    monkeypatch.setattr(urllib.request, "urlopen", ambiguous_response)
    with pytest.raises(RuntimeError, match="HTTP 503"):
        client.d1_query("INSERT INTO course_blocks_fts (id) VALUES (?)", ["applied"])
    assert len(writes) == 1


def test_fts_rows_share_block_rowid_and_deletes_never_scan_fts(tmp_path: Path) -> None:
    """FTS deletes by UNINDEXED id full-scan the table (6.8M D1 reads per sync, 2026-11-25)."""
    course = tmp_path / "notes/algebra"
    course.mkdir(parents=True)
    path = course / "lecture.md"
    path.write_text("::: {.lemma #lem:x}\nА.\n:::\n\n::: {.lemma #lem:y}\nБ.\n:::\n")
    cf = FakeBackend()
    cloudflare.sync_to_cloudflare(cf, *corpus.collect_corpus(tmp_path), skip_vectorize=True)
    path.write_text("::: {.lemma #lem:x}\nА изменено.\n:::\n")
    cloudflare.sync_to_cloudflare(cf, *corpus.collect_corpus(tmp_path), skip_vectorize=True)

    fts_deletes = [s for s in cf.sql if s.startswith("DELETE FROM course_blocks_fts WHERE")]
    assert fts_deletes and all("WHERE rowid IN (SELECT rowid FROM course_blocks" in s for s in fts_deletes)
    pairs = cf.db.execute(
        "SELECT f.rowid, b.rowid, f.statement_tex FROM course_blocks_fts f JOIN course_blocks b ON b.id = f.id"
    ).fetchall()
    assert [(r[0] == r[1], r[2]) for r in pairs] == [(True, "А изменено.")]
    assert cf.db.execute("SELECT count(*) FROM course_blocks_fts").fetchone()[0] == 1


def test_misaligned_legacy_fts_is_rebuilt_before_rowid_deletes(tmp_path: Path) -> None:
    course = tmp_path / "notes/algebra"
    course.mkdir(parents=True)
    path = course / "lecture.md"
    path.write_text("::: {.lemma #lem:x}\nА.\n:::\n\n::: {.lemma #lem:y}\nБ.\n:::\n")
    cf = FakeBackend()
    cloudflare.sync_to_cloudflare(cf, *corpus.collect_corpus(tmp_path), skip_vectorize=True)
    # Simulate the legacy layout: FTS rowids unrelated to course_blocks rowids.
    cf.db.execute("DELETE FROM service_config WHERE key = ?", [cloudflare.FTS_ROWID_MARKER])
    cf.db.execute("DELETE FROM course_blocks_fts")
    cf.db.execute(
        "INSERT INTO course_blocks_fts (rowid, id, statement_tex) SELECT rowid + 100, id, statement_tex FROM course_blocks ORDER BY id DESC"
    )
    path.write_text("::: {.lemma #lem:x}\nА изменено.\n:::\n\n::: {.lemma #lem:y}\nБ.\n:::\n")
    cloudflare.sync_to_cloudflare(cf, *corpus.collect_corpus(tmp_path), skip_vectorize=True)
    rows = cf.db.execute(
        "SELECT f.rowid = b.rowid, f.statement_tex FROM course_blocks_fts f JOIN course_blocks b ON b.id = f.id ORDER BY b.id"
    ).fetchall()
    assert [tuple(r) for r in rows] == [(1, "А изменено."), (1, "Б.")]


def test_vectorize_confirmation_reads_at_most_twenty_ids_per_request(monkeypatch):
    """Vectorize get_by_ids rejects more than 20 ids (error 40007, 2026-11-25)."""
    cf = cloudflare.CloudflareClient("account", "token", "db", "index")
    blocks = [[f"b{i}", str(i)] for i in range(25)]
    sizes = []

    def request(method, path, body: Any = None):
        if path.endswith("/info"):
            return {"result": {"processedUpToMutation": "unrelated"}}
        assert path.endswith("/get_by_ids")
        sizes.append(len(body["ids"]))
        assert len(body["ids"]) <= 20
        return {"result": [{"id": i, "metadata": {"content_hash": dict(blocks)[i]}} for i in body["ids"]]}

    monkeypatch.setattr(cf, "_req", request)
    monkeypatch.setattr(time, "sleep", lambda _: None)
    cf.wait_for_mutation({"action": "upsert", "mutation_id": "m", "blocks": blocks})
    assert sizes == [20, 5]


def test_vectorize_confirmation_backs_off_to_spare_the_api_rate_limit(monkeypatch):
    """Polling every 2 s hit Cloudflare's API rate limit (error 971) on a full sync, 2026-11-25."""
    cf = cloudflare.CloudflareClient("account", "token", "db", "index")
    polls = {"n": 0}

    def request(method, path, body=None):
        if path.endswith("/info"):
            polls["n"] += 1
            return {"result": {"processedUpToMutation": "m" if polls["n"] > 6 else "older"}}
        return {"result": []}

    sleeps = []
    monkeypatch.setattr(cf, "_req", request)
    monkeypatch.setattr(time, "sleep", sleeps.append)
    cf.wait_for_mutation({"action": "upsert", "mutation_id": "m", "blocks": [["a", "1"]]})
    assert sleeps == sorted(sleeps) and sleeps[0] == 2 and max(sleeps) <= 15 and sleeps[-1] > 5
    assert cloudflare.VECTOR_BATCH >= 50


def test_rate_limited_post_is_retried_after_waiting(monkeypatch):
    """A 429 (error 971) means Cloudflare rejected the request unprocessed: safe to retry, even a POST."""
    client = cloudflare.CloudflareClient("account", "token", "db", "index")
    calls, sleeps = [], []

    def rate_limited_then_ok(req, timeout):
        calls.append(req.data)
        if len(calls) < 3:
            raise urllib.error.HTTPError(
                req.full_url, 429, "slow down", Message(), io.BytesIO(b'{"errors":[{"code":971}]}')
            )
        return io.BytesIO(b'{"success": true, "result": [{"results": [{"n": 1}]}]}')

    monkeypatch.setattr(urllib.request, "urlopen", rate_limited_then_ok)
    monkeypatch.setattr(time, "sleep", sleeps.append)
    assert client.d1_query("SELECT 1 AS n") == [{"n": 1}]
    assert len(calls) == 3 and all(s >= 15 for s in sleeps)


def test_syllabi_are_found_by_words_and_take_no_vectors() -> None:
    docs, blocks, _ = corpus.collect_corpus(ROOT / "content")
    calculus = next(d for d in docs if d.course == "programs" and d.doc_id == "calculus")
    assert calculus.doc_kind == "program"
    syllabi = [b for b in blocks if b.course == "programs"]
    assert not any(b.vectorize_eligible or b.vectorize_candidate for b in syllabi)
    grading = next(b for b in syllabi if b.doc_id == "calculus" and b.anchor_id == "grading")
    assert "КР-1" in grading.statement_tex
    assert set(stemmer.tokenize_and_stem("матан ПУД")) <= set(grading.lemmas.split())
