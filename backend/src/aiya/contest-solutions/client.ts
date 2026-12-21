import type { FetchLike } from "../../types";
import type { Group, GroupRequest, HomeworkSource, SourceFailure } from "../source";

import { readBoundedText } from "../../http/request-json";
import { parsePage, UnknownStatus } from "./page";

function retryDelay(value: null | string): number {
  const fallback = 500 + ((crypto.getRandomValues(new Uint16Array(1))[0] ?? 0) % 500);
  if (value === null) {
    return fallback;
  }
  const ms = /^\d+$/u.test(value) ? Number(value) * 1000 : Date.parse(value) - Date.now();
  return Number.isNaN(ms) ? fallback : Math.max(ms, fallback);
}

type Failure = SourceFailure & { delay?: number };
type Attempt = Failure | Group | null;

async function attemptPage(
  fetcher: FetchLike,
  { group, etag, deadline }: GroupRequest,
): Promise<Attempt> {
  const timeout = Math.max(1, Math.min(8000, deadline - Date.now()));
  const response = await fetcher(`https://contest.solutions/hse/${group}/`, {
    headers: etag === null ? {} : { "If-None-Match": etag },
    redirect: "manual",
    signal: AbortSignal.timeout(timeout),
  });
  if (etag !== null && response.status === 304) {
    return null;
  }
  if (response.status !== 200) {
    await response.body?.cancel();
    const reason = `http_${response.status}` as const;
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

/** Read one group independently of cron, Durable Objects and D1. */
export function contestSolutions(fetcher: FetchLike): HomeworkSource {
  return async (request) => {
    for (let attempt = 0; attempt < 2; attempt++) {
      if (Date.now() >= request.deadline) {
        break;
      }
      let result: Attempt;
      try {
        result = await attemptPage(fetcher, request);
      } catch {
        result = { reason: "transport", delay: retryDelay(null) };
      }
      if (result === null || !("reason" in result)) {
        return result;
      }
      const { delay, reason } = result;
      if (attempt !== 0 || delay === undefined || Date.now() + delay >= request.deadline) {
        return { reason };
      }
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
    return { reason: "deadline" };
  };
}
