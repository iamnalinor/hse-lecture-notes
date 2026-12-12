import type { TrackedD1 } from "../db";

const eligible = `agent_items_json IS NOT NULL AND role='assistant'
  AND status IN ('done','stopped','incomplete','error') AND updated_at < ?
  AND NOT EXISTS (SELECT 1 FROM usage_runs WHERE thread_id = chat_messages.thread_id AND status='running')`;

const pageSize = 50;
export const replayQuery = `SELECT id,run_id,status,updated_at FROM chat_messages
  WHERE ${eligible} ORDER BY updated_at,id LIMIT ${pageSize + 1}`;

const matched = `SELECT chat_messages.id,thread_id FROM json_each(?) j
  CROSS JOIN chat_messages ON chat_messages.id = j.value ->> '$.id'
  WHERE run_id IS (j.value ->> '$.run_id') AND status = j.value ->> '$.status'
  AND updated_at = j.value ->> '$.updated_at' AND ${eligible}`;

// Both statements see the same message and run versions inside one D1 batch.
// Revision changes do not affect eligibility. IN deduplicates touched threads.
export async function clearReplay(
  db: TrackedD1,
  cutoff: number,
): Promise<{ cleared: number; more: boolean }> {
  const { results } = await db.all(db.prepare(replayQuery).bind(cutoff));
  if (results.length === 0) {
    return { cleared: 0, more: false };
  }
  const page = JSON.stringify(results.slice(0, pageSize));
  const [, messages] = await db.batch([
    db
      .prepare(`UPDATE chat_threads SET context_revision=context_revision+1
      WHERE id IN (SELECT thread_id FROM (${matched}))`)
      .bind(page, cutoff),
    db
      .prepare(`UPDATE chat_messages SET agent_items_json=NULL
      WHERE id IN (SELECT id FROM (${matched})) RETURNING id`)
      .bind(page, cutoff),
  ]);
  return { cleared: messages?.results.length ?? 0, more: results.length > pageSize };
}

export async function countReplay(
  db: TrackedD1,
  cutoff: number,
): Promise<null | { answers: number; threads: number }> {
  return await db.first<{ answers: number; threads: number }>(
    db
      .prepare(`SELECT count(*) answers,
    count(DISTINCT thread_id) threads FROM chat_messages WHERE ${eligible}`)
      .bind(cutoff),
  );
}
