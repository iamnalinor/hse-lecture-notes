import type { JwksDocument } from "../crypto";

/** Telegram's signing keys, one shared copy per isolate. */

const CACHE_TTL_MS = 10 * 60_000;
/** Anyone can send a token with an invented key id, so an early refresh is shared and rare. */
const REFRESH_INTERVAL_MS = 60_000;
const TIMEOUT_MS = 10_000;

const cache = new Map<string, { doc: Promise<JwksDocument>; fetchedAt: number }>();

async function fetchKeys(url: string, fetchImpl: typeof fetch): Promise<JwksDocument> {
  // The signal also covers reading the body.
  const resp = await fetchImpl(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!resp.ok) {
    throw new Error(`Failed to fetch Telegram JWKS (${resp.status})`);
  }
  return await resp.json();
}

async function loadKeys(
  url: string,
  fetchImpl: typeof fetch,
  { maxAgeMs, nowMs }: { maxAgeMs: number; nowMs: number },
): Promise<JwksDocument> {
  const cached = cache.get(url);
  if (cached !== undefined && nowMs - cached.fetchedAt < maxAgeMs) {
    return await cached.doc;
  }
  const doc = fetchKeys(url, fetchImpl);
  cache.set(url, { doc, fetchedAt: nowMs });
  try {
    return await doc;
  } catch (error) {
    if (cache.get(url)?.doc === doc) {
      cache.delete(url);
    }
    throw error;
  }
}

/** The keys to check a token signed with `kid`; an id missing from the cached copy asks for a newer one. */
export async function telegramKeysFor(
  kid: string | undefined,
  url: string,
  { fetchImpl, nowMs }: { fetchImpl: typeof fetch; nowMs: number },
): Promise<JwksDocument> {
  const keys = await loadKeys(url, fetchImpl, { maxAgeMs: CACHE_TTL_MS, nowMs });
  return kid === undefined || keys.keys.some((key) => key.kid === kid)
    ? keys
    : await loadKeys(url, fetchImpl, { maxAgeMs: REFRESH_INTERVAL_MS, nowMs });
}
