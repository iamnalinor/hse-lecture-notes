import type { TrackedD1 } from "../db";

import { PAGE_ROWS } from "./types";

export async function readRunPage(
  db: TrackedD1,
  threadId: string,
  after: null | string,
): Promise<D1Result<Record<string, unknown> & { id: string }>> {
  return await db.all<Record<string, unknown> & { id: string }>(
    db
      .prepare(`SELECT * FROM usage_runs WHERE thread_id = ? ${after === null ? "" : "AND id > ?"}
      AND status != 'running' ORDER BY id LIMIT ?`)
      .bind(threadId, ...(after === null ? [] : [after]), PAGE_ROWS + 1),
  );
}
