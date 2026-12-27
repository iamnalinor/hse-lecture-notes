import { TrackedD1 } from "../db";
import { logEvent } from "../logger";
import { type Group, GROUPS, type HomeworkSource } from "./source";
import { isValidGroup, persist, readSnapshot } from "./store";

export type FailedGroup = { readonly group: string; readonly reason: string };

/** Reads every group page and records what changed; `failed` lists the pages that were not read. */
export async function synchronize(
  raw: D1Database,
  source: HomeworkSource,
): Promise<{ failed: readonly FailedGroup[]; size: number | undefined }> {
  const deadline = Date.now() + 90_000;
  const fetchDeadline = deadline - 5000;
  const db = new TrackedD1(raw);
  const snapshot = await readSnapshot(db);
  const pages: Record<string, Group> = {};
  const queue = GROUPS.values();
  const failed: FailedGroup[] = [];
  async function poll() {
    for (const key of queue) {
      let page;
      try {
        page = await source({
          group: key,
          etag: snapshot.groups[key]?.etag ?? null,
          deadline: fetchDeadline,
        });
      } catch {
        // An unexpected adapter error must not discard other groups.
        failed.push({ group: key, reason: "source_error" });
        continue;
      }
      if (page === null) {
        continue;
      }
      if ("reason" in page) {
        failed.push({ group: key, reason: page.reason });
      } else if (isValidGroup(page)) {
        pages[key] = page;
      } else {
        failed.push({ group: key, reason: "invalid_group" });
      }
    }
  }
  await Promise.all([poll(), poll(), poll()]);
  const events = await persist(db, snapshot, { pages, deadline });
  logEvent(failed.length === 0 ? "info" : "warn", "aiya_sync", {
    failed,
    events,
    pages: Object.keys(pages).length,
    ...db.telemetry.snapshot(),
  });
  return { failed, size: snapshot.size };
}
