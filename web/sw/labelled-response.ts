import { contentHash, HASH_HEADER } from "../src/domain/offline.ts";

/** Fetches past the HTTP cache and labels the copy with the hash of what actually arrived. */
export const fetchLabelled = async (
  url: string,
  options: Pick<RequestInit, "priority" | "signal"> = {},
): Promise<Response> => {
  const response = await fetch(url, { cache: "no-cache", ...options });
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
