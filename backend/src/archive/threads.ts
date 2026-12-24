import type { TrackedD1 } from "../db";

import {
  checkpointVerification,
  didBeginArchive,
  didSaveThreadProgress,
  listThreadCandidates,
  readMessagePage,
  type ThreadCandidate,
} from "./repo";
import { readRunPage } from "./runs";
import { type ArchiveStoragePort, readVerifiedLink, writeVerified } from "./storage";
import { type ArchiveBatchStats, MAX_THREAD_PAGES, PAGE_ROWS } from "./types";

type Batch = { db: TrackedD1; storage: ArchiveStoragePort; stats: ArchiveBatchStats };
type Cursor = {
  token: string;
  lastSeq: null | number;
  lastRunId: null | string;
  previousPart: null | string;
  runCount: number;
};

// Finish messages first. A short thread and its runs fit in a single object.
async function readPage(db: TrackedD1, candidate: ThreadCandidate, cursor: Cursor) {
  const { max_seq: maxSeq, id } = candidate;
  const messages =
    maxSeq === null || cursor.lastSeq === maxSeq
      ? []
      : await readMessagePage(db, id, { afterSeq: cursor.lastSeq, maxSeq });
  if (cursor.lastSeq !== maxSeq && messages.length === 0) {
    return null;
  }
  const lastSeq = messages.at(-1)?.seq ?? cursor.lastSeq;
  const result = lastSeq === maxSeq ? await readRunPage(db, id, cursor.lastRunId) : null;
  const runs = result?.results.slice(0, PAGE_ROWS) ?? [];
  return {
    messages,
    runs,
    lastSeq,
    lastRunId: runs.at(-1)?.id ?? cursor.lastRunId,
    complete: result !== null && result.results.length <= PAGE_ROWS,
  };
}

const MAX_RECHECKS = 8;

// Walk the saved chain only when the final page is ready. Longer chains resume
// at verify_key. Recheck the head on every resume to catch a changed bucket.
async function verifyChain(
  { db, storage, stats }: Batch,
  candidate: ThreadCandidate,
  cursor: Cursor,
) {
  const { previousPart, token } = cursor;
  if (previousPart === null) {
    return "verified";
  }
  const { id, verify_key: verifyKey } = candidate;
  const snapshot = { id, token, previousPart, verifyKey };
  let key: null | string = previousPart;
  while (key !== null && stats.partsRechecked < MAX_RECHECKS) {
    const link = await readVerifiedLink(storage, key);
    Object.assign(stats, { partsRechecked: stats.partsRechecked + 1 });
    if (link === undefined) {
      const reset = await checkpointVerification(db, snapshot, null);
      Object.assign(stats, { chainsReset: stats.chainsReset + reset });
      return "invalid";
    }
    key = key === previousPart && verifyKey !== null ? verifyKey : link;
  }
  if (key === null) {
    return "verified";
  }
  const advanced = await checkpointVerification(db, snapshot, key);
  Object.assign(stats, { verificationPending: advanced > 0 });
  return "pending";
}

async function commitPage(batch: Batch, candidate: ThreadCandidate, cursor: Cursor) {
  const { db, storage, stats } = batch;
  const page = await readPage(db, candidate, cursor);
  if (page === null) {
    return null;
  }
  if (page.complete && candidate.last_part_key !== null) {
    const state = await verifyChain(batch, candidate, cursor);
    if (state !== "verified") {
      return state;
    }
  }
  const {
    verify_key: _verify,
    max_seq: _max,
    last_seq: _seq,
    last_run_id: _run,
    run_count: _count,
    last_part_key: _part,
    token: _token,
    ...thread
  } = candidate;
  const { messages, runs, complete, lastSeq, lastRunId } = page;
  const { previousPart, token } = cursor;
  const day = new Date(thread.updated_at).toISOString().slice(0, 10);
  const record = complete
    ? {
        kind: previousPart === null ? "thread" : "thread_manifest",
        thread,
        previousPart,
        messages,
        runs,
      }
    : { kind: "thread_part", threadId: thread.id, previousPart, messages, runs };
  const partKey = await writeVerified(
    storage,
    `${complete ? "archives" : "archive-parts"}/${day}`,
    [record],
  );
  stats.archivesWritten++;
  stats.runsFound += runs.length;
  const runCount = cursor.runCount + runs.length;
  const isSaved = await didSaveThreadProgress(db, candidate, {
    token,
    lastSeq,
    lastRunId,
    runCount,
    previousPart,
    partKey,
    complete,
  });
  return isSaved ? { token, lastSeq, lastRunId, runCount, previousPart: partKey, complete } : null;
}

async function archiveThread(batch: Batch, candidate: ThreadCandidate): Promise<void> {
  const { db, stats } = batch;
  const token = candidate.token ?? crypto.randomUUID();
  if (candidate.token === null && !(await didBeginArchive(db, candidate, token))) {
    stats.threadsSkippedRace++;
    return;
  }
  let cursor: Cursor = {
    token,
    lastSeq: candidate.last_seq,
    lastRunId: candidate.last_run_id,
    previousPart: candidate.last_part_key,
    runCount: candidate.run_count,
  };
  while (stats.archivesWritten < MAX_THREAD_PAGES) {
    const next = await commitPage(batch, candidate, cursor);
    if (typeof next === "string") {
      return;
    }
    if (next === null) {
      stats.threadsSkippedRace++;
      return;
    }
    stats.pagesCommitted++;
    if (next.complete) {
      stats.threadsDeleted++;
      stats.runsDeleted += next.runCount;
      return;
    }
    cursor = next;
  }
}

export async function archiveThreads(batch: Batch, cutoff: number): Promise<{ more: boolean }> {
  const { db, stats } = batch;
  const threads = await listThreadCandidates(db, cutoff, MAX_THREAD_PAGES);
  stats.threadsFound = threads.results.length;
  for (const candidate of threads.results) {
    await archiveThread(batch, candidate);
    if (stats.archivesWritten >= MAX_THREAD_PAGES || stats.partsRechecked >= MAX_RECHECKS) {
      break;
    }
  }
  return {
    more:
      stats.verificationPending ||
      (stats.pagesCommitted > 0 &&
        (stats.archivesWritten === MAX_THREAD_PAGES || stats.partsRechecked >= MAX_RECHECKS)),
  };
}
