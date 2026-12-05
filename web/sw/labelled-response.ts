import { contentHash, HASH_HEADER } from "../src/domain/offline.ts";

const NAVIGATION_TIMEOUT_MS = 4000;

/** Cancel a stalled navigation while waiting for headers. The body can stream at its own pace. */
export const fetchNavigation = async (url: string, init: RequestInit): Promise<Response> => {
  const abort = new AbortController();
  const timer = setTimeout(() => {
    abort.abort();
  }, NAVIGATION_TIMEOUT_MS);
  try {
    return await fetch(url, { ...init, signal: abort.signal });
  } finally {
    clearTimeout(timer);
  }
};

/** Fetches past the HTTP cache and labels the copy with the hash of what actually arrived. */
export const fetchLabelled = async (
  url: string,
  options: { priority?: RequestPriority; navigation?: boolean } = {},
): Promise<Response> => {
  const request = options.navigation === true ? fetchNavigation : fetch;
  const response = await request(url, { cache: "no-cache", priority: options.priority ?? "auto" });
  if (!response.ok) {
    throw new Error(`${url}: ${String(response.status)}`);
  }
  const body = await response.arrayBuffer();
  const headers = new Headers(response.headers);
  headers.set(HASH_HEADER, await contentHash(body));
  return new Response(body, { headers, status: response.status, statusText: response.statusText });
};

export const labelOf = (response: Response | undefined): string | undefined =>
  response?.headers.get(HASH_HEADER) ?? undefined;
