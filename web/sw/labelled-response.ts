import { fetchWithTimeouts } from "../src/api/fetch-with-timeouts.ts";
import { type CachedHashes, contentHash, HASH_HEADER } from "../src/domain/offline.ts";

const NAVIGATION_TIMEOUT_MS = 4000;

/** Cancel a stalled navigation while waiting for headers. The body can stream at its own pace. */
export const fetchNavigation = async (url: string): Promise<Response> => {
  const abort = new AbortController();
  const timer = setTimeout(() => {
    abort.abort();
  }, NAVIGATION_TIMEOUT_MS);
  try {
    return await fetch(url, { cache: "no-cache", redirect: "manual", signal: abort.signal });
  } finally {
    clearTimeout(timer);
  }
};

/** Fetches past the HTTP cache and labels the copy with the hash of what actually arrived. */
export const fetchLabelled = async (
  url: string,
  options: { priority?: RequestPriority; navigation?: boolean } = {},
): Promise<Response> => {
  const init = { cache: "no-cache", priority: options.priority ?? "auto" } as const;
  const response =
    options.navigation === true
      ? await fetchWithTimeouts(url, init, NAVIGATION_TIMEOUT_MS)
      : await fetch(url, init);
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

export const cachedHashes = async (
  cache: Cache,
  pathByUrl: ReadonlyMap<string, string>,
): Promise<CachedHashes> => {
  const requests = await cache.keys();
  const labels = await Promise.all(
    requests.map(async (request) => labelOf(await cache.match(request))),
  );
  const entries = requests.map((request, at): [string, string | undefined] => {
    const url = new URL(request.url);
    const query = url.search;
    url.search = "";
    const path = pathByUrl.get(url.href);
    return [path === undefined ? request.url : path + query, labels[at]];
  });
  return new Map(entries);
};
