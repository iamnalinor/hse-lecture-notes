import type { ArchiveStoragePort } from "./archive/storage";
import type { ArchiveBatchStats } from "./archive/types";
import type { TrackedD1 } from "./db";
import type { ServicePolicy } from "./types";

import { countOrphans, countThreads } from "./archive/archive-repo";
import { clearReplay, countReplay } from "./archive/replay";
import { archiveThreads } from "./archive/threads";
import { logEvent } from "./logger";

export { type ArchiveStoragePort, r2ToArchiveStorage } from "./archive/storage";
export type { ArchiveBatchStats } from "./archive/types";

const DAY_MS = 86_400_000;
type ArchivePolicy = Pick<
  ServicePolicy,
  "agentReplayAfterDays" | "archiveAfterDays" | "archiveEnabled" | "archiveMaxBatches"
>;

function isValidPolicy(policy: ArchivePolicy) {
  return (
    typeof policy.archiveEnabled === "boolean" &&
    Number.isSafeInteger(policy.archiveMaxBatches) &&
    policy.archiveMaxBatches > 0 &&
    Number.isSafeInteger(policy.agentReplayAfterDays) &&
    policy.agentReplayAfterDays > 0 &&
    Number.isSafeInteger(policy.archiveAfterDays) &&
    policy.archiveAfterDays > policy.agentReplayAfterDays &&
    Number.isSafeInteger(policy.archiveAfterDays * DAY_MS)
  );
}

/** Daily cron entrypoint on the SQLite-backed Durable Object. */
export async function runArchiveBatch(
  db: TrackedD1,
  storage: ArchiveStoragePort | null,
  policy?: ArchivePolicy,
  now = Date.now(),
  reserveBatch: () => number = () => 1,
): Promise<ArchiveBatchStats> {
  const stats: ArchiveBatchStats = {
    replayCleared: 0,
    pagesCommitted: 0,
    partsRechecked: 0,
    chainsReset: 0,
    verificationPending: false,
    orphanRuns: 0,
    threadsFound: 0,
    threadsDeleted: 0,
    threadsSkippedRace: 0,
    runsFound: 0,
    runsDeleted: 0,
    archivesWritten: 0,
    needsContinuation: false,
  };
  if (storage === null) {
    logEvent("warn", "archive_skipped_no_bucket");
    return stats;
  }
  if (policy == null || !isValidPolicy(policy)) {
    logEvent("warn", "archive_invalid_policy");
    return stats;
  }
  const cutoff = now - policy.archiveAfterDays * DAY_MS;
  const replayCutoff = now - policy.agentReplayAfterDays * DAY_MS;
  if (!policy.archiveEnabled) {
    logEvent("info", "archive_dry_run", {
      replay: await countReplay(db, replayCutoff),
      ready: await countThreads(db, cutoff),
      ...(await countOrphans(db)),
      ...db.telemetry.snapshot(),
    });
    return stats;
  }
  const batch = reserveBatch();
  if (batch > policy.archiveMaxBatches) {
    logEvent("warn", "archive_budget_exhausted");
    return stats;
  }
  try {
    await storage.checkAccess();
  } catch {
    logEvent("warn", "archive_bucket_unavailable");
    return stats;
  }
  if (batch === 1) {
    const orphanCounts = await countOrphans(db);
    stats.orphanRuns = orphanCounts?.orphans ?? 0;
  }
  const replay = await clearReplay(db, replayCutoff);
  stats.replayCleared = replay.cleared;
  const threads = await archiveThreads({ db, storage, stats }, cutoff);
  const hasMore = threads.more || (replay.cleared > 0 && replay.more);
  stats.needsContinuation = hasMore && batch < policy.archiveMaxBatches;
  logEvent("info", "archive_batch_complete", {
    ...stats,
    batch,
    budgetExhausted: hasMore && !stats.needsContinuation,
    ...db.telemetry.snapshot(),
  });
  return stats;
}
