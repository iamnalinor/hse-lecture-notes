import type { FetchLike } from "../types";

export function githubHeaders(token: string): Headers {
  const headers = new Headers({
    Accept: "application/vnd.github+json",
    "User-Agent": "hse-lecture-notes-api",
    "X-GitHub-Api-Version": "2022-11-28",
  });
  headers.set("Authorization", `Bearer ${token}`);
  return headers;
}

function retryAfterMs(hint: null | string) {
  if (hint === null) {
    return 0;
  }
  return /^\d+$/u.test(hint) ? Number(hint) * 1000 : Date.parse(hint) - Date.now();
}

// The cron can absorb one short retry. Leave longer rate limits for the next poll.
function githubRetryDelay({ headers, status }: Response): null | number {
  const canIndicateLimit = [403, 429].includes(status);
  if (!canIndicateLimit && status < 500) {
    return null;
  }
  const hint = headers.get("Retry-After");
  const isExhausted = headers.get("X-RateLimit-Remaining") === "0";
  const reset = isExhausted ? Number(headers.get("X-RateLimit-Reset")) * 1000 : 0;
  if (status === 403 && !isExhausted && hint === null) {
    return null;
  }
  const delay = Math.max(0, retryAfterMs(hint), reset - Date.now());
  if (delay === 0 && canIndicateLimit) {
    return 60_000;
  }
  return delay <= 60_000 ? Math.max(1000, delay) : null;
}

export async function githubGet<T>(url: string, token: string, fetcher: FetchLike): Promise<T> {
  // Reads are idempotent. A lost dispatch response may already have queued a run.
  for (let attempt = 0; ; attempt++) {
    let delay: null | number = 1000;
    try {
      const response = await fetcher(url, {
        headers: githubHeaders(token),
        signal: AbortSignal.timeout(15_000),
      });
      if (response.ok) {
        return await response.json<T>();
      }
      delay = githubRetryDelay(response);
      await response.body?.cancel();
      throw new Error(`GitHub runs: HTTP ${String(response.status)}`);
    } catch (error) {
      if (attempt === 1 || delay === null || error instanceof SyntaxError) {
        throw error;
      }
      const wait = delay;
      await new Promise<void>((resolve) => setTimeout(resolve, wait));
    }
  }
}
