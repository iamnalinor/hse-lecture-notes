import type { TrackedD1 } from "../db";
import type { Env, FetchLike } from "../types";
import type { FailedGroup } from "./sync";

import { didSendOwnerAlert } from "../ops/telegram-alerts";

/** The site is down for an hour now and then: only a group that keeps failing needs the owner. */
const FAILING_AFTER_MS = 3 * 60 * 60_000;
const FAILING_SINCE = "failingSince";

type FailingSince = Readonly<Record<string, number>>;
type Storage = {
  get(key: string): Promise<unknown>;
  put(key: string, value: FailingSince): Promise<void>;
};

/**
Tells the owner about homework pages that have not been read for hours: students keep seeing the last good marks, and
nothing else shows that they are old. An unchanged page (HTTP 304) counts as read.
*/
export async function alertFailingGroups(
  {
    db,
    env,
    storage,
  }: {
    readonly db: TrackedD1;
    readonly env: Pick<Env, "OWNER_TELEGRAM_ID" | "TELEGRAM_BOT_TOKEN">;
    readonly storage: Storage;
  },
  failed: readonly FailedGroup[],
  { fetcher, now }: { readonly fetcher: FetchLike; readonly now: number },
): Promise<void> {
  const before = ((await storage.get(FAILING_SINCE)) ?? {}) as FailingSince;
  if (failed.length === 0 && Object.keys(before).length === 0) {
    return;
  }
  const since = Object.fromEntries(failed.map(({ group }) => [group, before[group] ?? now]));
  await storage.put(FAILING_SINCE, since);
  const stale = failed.filter(({ group }) => now - (since[group] ?? now) >= FAILING_AFTER_MS);
  if (stale.length === 0) {
    return;
  }
  const list = stale.map(({ group, reason }) => `${group}: ${reason}`).join("\n");
  await didSendOwnerAlert(
    env,
    db,
    "lastHomeworkSourceErrorAt",
    `AIYA homework pages are not read, students see the last good marks:\n${list}`,
    now,
    fetcher,
  );
}
