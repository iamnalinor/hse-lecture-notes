import type { FetchLike } from "../types";

import { TrackedD1 } from "../db";
import { logEvent } from "../logger";
import { readBoundedText } from "../request-json";
import { type Group, parsePage, UnknownStatus } from "./page";
import { GROUPS, persist, readSnapshot } from "./store";

function retryDelay(value: null | string): number {
  const fallback = 500 + ((crypto.getRandomValues(new Uint16Array(1))[0] ?? 0) % 500);
  if (value === null) {
    return fallback;
  }
  const ms = /^\d+$/u.test(value) ? Number(value) * 1000 : Date.parse(value) - Date.now();
  return Number.isNaN(ms) ? fallback : Math.max(ms, fallback);
}

type Source = { fetcher: FetchLike; deadline: number };
type Failure = { reason: string; delay?: number };

async function attemptPage(
  source: Source,
  group: string,
  etag: null | string,
): Promise<Failure | Group | null> {
  const timeout = Math.max(1, Math.min(8000, source.deadline - Date.now()));
  const response = await source.fetcher(`https://contest.solutions/hse/${group}/`, {
    headers: etag === null ? {} : { "If-None-Match": etag },
    redirect: "manual",
    signal: AbortSignal.timeout(timeout),
  });
  if (etag !== null && response.status === 304) {
    return null;
  }
  if (response.status !== 200) {
    await response.body?.cancel();
    const reason = `http_${response.status}`;
    return [408, 429].includes(response.status) || response.status >= 500
      ? { reason, delay: retryDelay(response.headers.get("retry-after")) }
      : { reason };
  }
  return await decodePage(response, group);
}
async function decodePage(response: Response, group: string): Promise<Failure | Group> {
  const body = await readBoundedText(response, 1_000_000);
  if (body === null) {
    return { reason: "body_limit" };
  }
  try {
    return parsePage(group, body.text, response.headers);
  } catch (error) {
    return {
      reason: error instanceof UnknownStatus ? "unknown_status" : "invalid_page",
      delay: retryDelay(null),
    };
  }
}

async function download(
  source: Source,
  group: string,
  etag: null | string,
): Promise<Failure | Group | null> {
  for (let attempt = 0; attempt < 2; attempt++) {
    const remaining = source.deadline - Date.now();
    if (remaining <= 0) {
      break;
    }
    let result;
    try {
      result = await attemptPage(source, group, etag);
    } catch {
      result = { reason: "transport", delay: retryDelay(null) };
    }
    if (result === null || !("delay" in result) || result.delay === undefined) {
      return result;
    }
    if (attempt !== 0 || Date.now() + result.delay >= source.deadline) {
      return result;
    }
    await new Promise((resolve) => setTimeout(resolve, result.delay));
  }
  return { reason: "deadline" };
}

export async function synchronize(
  raw: D1Database,
  fetcher: FetchLike,
): Promise<number | undefined> {
  const deadline = Date.now() + 90_000;
  const source = { fetcher, deadline: deadline - 5000 };
  const db = new TrackedD1(raw);
  const snapshot = await readSnapshot(db);
  const pages: Record<string, Group> = {};
  const queue = GROUPS.values();
  const failed: { group: string; reason: string }[] = [];
  async function poll() {
    for (const key of queue) {
      const page = await download(source, key, snapshot.groups[key]?.etag ?? null);
      if (page === null) {
        continue;
      }
      if ("reason" in page) {
        failed.push({ group: key, reason: page.reason });
      } else {
        pages[key] = page;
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
  if (failed.length === GROUPS.length) {
    throw new Error("No AIYA group pages available");
  }
  return snapshot.size;
}
