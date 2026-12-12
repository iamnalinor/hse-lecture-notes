import type { TrackedD1 } from "../db";

import { PAGE_BYTES, PAGE_ROWS } from "./types";

/** SQL of the archiver over `chat_threads`, `chat_messages`, `usage_runs` and `archive_thread_progress`. */

export interface ThreadSnapshot {
  id: string;
  title: string;
  generated_title: string | null;
  context_limited: number;
  context_revision: number;
  browser_id: string | null;
  telegram_id: number | null;
  created_at: number;
  updated_at: number;
}

/** A thread old enough to archive, with where a previous partial archive of the same snapshot stopped. */
export interface ThreadCandidate extends ThreadSnapshot {
  max_seq: number | null;
  token: string | null;
  last_seq: number | null;
  last_run_id: string | null;
  run_count: number;
  last_part_key: string | null;
  verify_key: string | null;
}

const idle = `NOT EXISTS (SELECT 1 FROM usage_runs WHERE thread_id = chat_threads.id AND status = 'running')
  AND NOT EXISTS (SELECT 1 FROM chat_messages WHERE thread_id = chat_threads.id AND (agent_items_json IS NOT NULL OR status='running'))`;

const sameVersion = `id = ? AND updated_at = ? AND context_revision = ?
  AND (SELECT MAX(seq) FROM chat_messages WHERE thread_id = chat_threads.id) IS ?`;
// Recheck all blockers at selection, start and deletion. Intermediate pages only
// advance a cursor. Scanning every message on every page would be quadratic.
const unchangedThread = `${sameVersion} AND ${idle}`;

function fingerprint(c: ThreadCandidate) {
  return [c.id, c.updated_at, c.context_revision, c.max_seq];
}

export async function countThreads(
  db: TrackedD1,
  cutoff: number,
): Promise<null | Record<string, unknown>> {
  return await db.first(
    db
      .prepare(`SELECT count(*) AS threads,
    coalesce(sum((SELECT count(*) FROM chat_messages WHERE thread_id=chat_threads.id)),0) AS messages,
    coalesce(sum((SELECT count(*) FROM usage_runs WHERE thread_id=chat_threads.id)),0) AS runs
    FROM chat_threads WHERE updated_at < ? AND ${idle}`)
      .bind(cutoff),
  );
}

export async function countOrphans(db: TrackedD1): Promise<null | { orphans: number }> {
  return await db.first<{ orphans: number }>(
    db.prepare(`SELECT count(*) AS orphans FROM usage_runs r
    WHERE NOT EXISTS (SELECT 1 FROM chat_threads WHERE id = r.thread_id)`),
  );
}

export async function listThreadCandidates(
  db: TrackedD1,
  cutoff: number,
  limit: number,
): Promise<D1Result<ThreadCandidate>> {
  return await db.all<ThreadCandidate>(
    db
      .prepare(`WITH candidates AS MATERIALIZED (
      SELECT id, title, generated_title, context_limited, context_revision,
             browser_id, telegram_id, created_at, updated_at,
             (SELECT MAX(seq) FROM chat_messages WHERE thread_id = chat_threads.id) AS max_seq
      FROM chat_threads WHERE updated_at < ?
        AND ${idle}
      ORDER BY updated_at,id LIMIT ?
    )
    SELECT c.*,p.token,p.last_seq,p.last_run_id,COALESCE(p.run_count,0) run_count,p.last_part_key,p.verify_key FROM candidates c LEFT JOIN archive_thread_progress p
      ON p.thread_id = c.id AND p.snapshot_updated_at = c.updated_at AND p.snapshot_revision = c.context_revision AND p.max_seq IS c.max_seq
    ORDER BY c.updated_at,c.id`)
      .bind(cutoff, limit),
  );
}

export async function readMessagePage(
  db: TrackedD1,
  threadId: string,
  { afterSeq, maxSeq }: { afterSeq: number | null; maxSeq: number },
): Promise<(Record<string, unknown> & { seq: number })[]> {
  // Inspect sizes before copying payloads into the Worker. A single large row
  // is a page of its own, bounded by D1's row limit.
  const size = [
    "content_tex",
    "quote_json",
    "steps_json",
    "prompt_context_json",
    "error_message",
    "suggestion",
  ]
    .map((column) => `coalesce(length(CAST(${column} AS BLOB)),0)`)
    .join(" + ");
  const after = afterSeq === null ? "" : "AND seq > ?";
  const page = await db.all<Record<string, unknown> & { seq: number }>(
    db
      .prepare(`
    WITH candidates AS MATERIALIZED (
      SELECT seq, ${size} AS bytes FROM chat_messages WHERE thread_id = ? ${after} AND seq <= ?
      ORDER BY seq LIMIT ?
    ), sizes AS (
      SELECT seq, sum(bytes) OVER (ORDER BY seq) AS total, row_number() OVER (ORDER BY seq) AS n FROM candidates
    )
    SELECT m.id,m.seq,m.role,m.status,m.course,m.doc_id,m.content_tex,m.quote_json,m.steps_json,
           m.error_message,m.prompt_context_json,m.suggestion,m.run_id,m.created_at,m.updated_at
    FROM sizes JOIN chat_messages m ON m.thread_id = ? AND m.seq = sizes.seq
    WHERE sizes.n = 1 OR sizes.total <= ? ORDER BY m.seq
  `)
      .bind(
        threadId,
        ...(afterSeq === null ? [] : [afterSeq]),
        maxSeq,
        PAGE_ROWS,
        threadId,
        PAGE_BYTES,
      ),
  );
  return page.results;
}

/** Install the mutation guard before reading the first page of runs. */
export async function beginArchive(
  db: TrackedD1,
  c: ThreadCandidate,
  token: string,
): Promise<boolean> {
  const result = await db.run(
    db
      .prepare(`INSERT INTO archive_thread_progress
    (thread_id,token,snapshot_updated_at,snapshot_revision,max_seq)
    SELECT id,?,updated_at,context_revision,? FROM chat_threads WHERE ${unchangedThread}
    ON CONFLICT(thread_id) DO UPDATE SET token=excluded.token,
      snapshot_updated_at=excluded.snapshot_updated_at,snapshot_revision=excluded.snapshot_revision,
      max_seq=excluded.max_seq,last_seq=NULL,last_run_id=NULL,run_count=0,last_part_key=NULL,verify_key=NULL
    WHERE snapshot_updated_at != excluded.snapshot_updated_at OR snapshot_revision != excluded.snapshot_revision
      OR max_seq IS NOT excluded.max_seq`)
      .bind(token, c.max_seq, ...fingerprint(c)),
  );
  return result.meta.changes > 0;
}

/** One compare-and-swap per verified page. The final update triggers atomic deletion. */
export async function saveThreadProgress(
  db: TrackedD1,
  c: ThreadCandidate,
  progress: {
    token: string;
    lastSeq: number | null;
    lastRunId: string | null;
    runCount: number;
    previousPart: string | null;
    partKey: string;
    complete: boolean;
  },
): Promise<boolean> {
  const result = await db.run(
    db
      .prepare(`UPDATE archive_thread_progress SET
    last_seq=?, last_run_id=?, run_count=?, last_part_key=?, complete=?
    WHERE thread_id=? AND token=? AND last_part_key IS ?
      AND EXISTS(SELECT 1 FROM chat_threads WHERE ${progress.complete ? unchangedThread : sameVersion})`)
      .bind(
        progress.lastSeq,
        progress.lastRunId,
        progress.runCount,
        progress.partKey,
        Number(progress.complete),
        c.id,
        progress.token,
        progress.previousPart,
        ...fingerprint(c),
      ),
  );
  return result.meta.changes > 0;
}

/** Pause the backwards verification walk, or restart the archive if a part vanished. */
export async function checkpointVerification(
  db: TrackedD1,
  snapshot: {
    id: string;
    token: string;
    previousPart: string;
    verifyKey: string | null;
  },
  next: string | null,
): Promise<number> {
  const predicate = "thread_id=? AND token=? AND last_part_key=? AND verify_key IS ?";
  const stmt =
    next === null
      ? db.prepare(`DELETE FROM archive_thread_progress WHERE ${predicate}`)
      : db.prepare(`UPDATE archive_thread_progress SET verify_key=? WHERE ${predicate}`);
  const result = await db.run(
    stmt.bind(
      ...(next === null ? [] : [next]),
      snapshot.id,
      snapshot.token,
      snapshot.previousPart,
      snapshot.verifyKey,
    ),
  );
  return result.meta.changes;
}
