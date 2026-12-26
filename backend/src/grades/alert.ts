import type { TrackedD1 } from "../db";
import type { Env, FetchLike } from "../types";

import { didSendOwnerAlert } from "../ops/telegram-alerts";

/** Google fails now and then: a source is broken only when its hourly checks keep failing. */
const STALE_AFTER_MS = 3 * 60 * 60_000;

/**
Tells the owner about sources that stopped being read, e.g. after a teacher renamed a column: students keep seeing the
last good marks, and nothing else shows that they are old. A source that has never been read is told of at once: the
owner has just added it, most likely with a mistake.
*/
export async function alertStaleSources(
  env: Pick<Env, "OWNER_TELEGRAM_ID" | "TELEGRAM_BOT_TOKEN">,
  db: TrackedD1,
  { fetcher, now }: { readonly fetcher: FetchLike; readonly now: number },
): Promise<void> {
  const stale = await db.all<{ readonly id: string; readonly error: string }>(
    db
      .prepare(
        `SELECT id, error FROM grade_sources
          WHERE error IS NOT NULL AND coalesce(succeeded_at, 0) <= ? ORDER BY id`,
      )
      .bind(now - STALE_AFTER_MS),
  );
  if (stale.results.length === 0) {
    return;
  }
  const list = stale.results.map(({ error, id }) => `${id}: ${error}`).join("\n");
  await didSendOwnerAlert(
    env,
    db,
    "lastGradeSourceErrorAt",
    `Grade sources are not read, students see the last good marks, if any:\n${list}`,
    now,
    fetcher,
  );
}
