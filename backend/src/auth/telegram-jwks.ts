import type { JwksDocument } from "../crypto";

/** Telegram's signing keys, one shared copy per isolate. */

const CACHE_TTL_MS = 10 * 60_000;
/** Anyone can send a token with an invented key id, so an early refresh is shared and rare. */
const REFRESH_INTERVAL_MS = 60_000;
const TIMEOUT_MS = 10_000;

type Entry = {
  doc: Promise<JwksDocument>;
  fetchedAt: number;
  /** When the last early refresh failed: the next one waits for the interval, as after a successful one. */
  refreshFailedAt?: number;
};

type LoadOptions = { fetchImpl: typeof fetch; nowMs: number; isRefresh: boolean };

const cache = new Map<string, Entry>();

const KEY_FIELDS = ["kid", "kty", "n", "e"] as const;

/** A key document: every key carries the fields a signature is checked with. Anything else is not cached. */
function isJwksDocument(value: unknown): value is JwksDocument {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const keys = (value as { keys?: unknown }).keys;
  return (
    Array.isArray(keys) &&
    keys.every(
      (key) =>
        typeof key === "object" &&
        key !== null &&
        KEY_FIELDS.every((name) => {
          const field = (key as Record<string, unknown>)[name];
          return typeof field === "string" && field.trim() !== "";
        }),
    )
  );
}

async function fetchKeys(url: string, fetchImpl: typeof fetch): Promise<JwksDocument> {
  // The signal also covers reading the body.
  const resp = await fetchImpl(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!resp.ok) {
    throw new Error(`Failed to fetch Telegram JWKS (${resp.status})`);
  }
  const doc: unknown = await resp.json();
  if (!isJwksDocument(doc)) {
    throw new Error("Telegram JWKS is not a key document");
  }
  return doc;
}

/** Whether the cached copy answers without a request. */
function isFresh(entry: Entry, nowMs: number, isRefresh: boolean): boolean {
  const age = nowMs - entry.fetchedAt;
  const isRefreshDue = isRefresh && age >= REFRESH_INTERVAL_MS;
  const isWaiting = nowMs - (entry.refreshFailedAt ?? -Infinity) < REFRESH_INTERVAL_MS;
  return age < CACHE_TTL_MS && (!isRefreshDue || isWaiting);
}

/** A request for a newer copy: what it is to replace and when it started. */
type Attempt = { cached: Entry | undefined; doc: Promise<JwksDocument>; nowMs: number };

/** After a failed request: a copy still valid stays, with the next early refresh postponed; otherwise nothing does. */
function afterFailure(url: string, { cached, doc, nowMs }: Attempt): void {
  if (cache.get(url)?.doc !== doc) {
    return;
  }
  if (cached !== undefined && nowMs - cached.fetchedAt < CACHE_TTL_MS) {
    // An early refresh failed: the previous copy is valid still, so it stays and the next attempt waits.
    cache.set(url, { ...cached, refreshFailedAt: nowMs });
  } else {
    cache.delete(url);
  }
}

async function loadKeys(
  url: string,
  { fetchImpl, nowMs, isRefresh }: LoadOptions,
): Promise<JwksDocument> {
  const cached = cache.get(url);
  if (cached !== undefined && isFresh(cached, nowMs, isRefresh)) {
    return await cached.doc;
  }
  const doc = fetchKeys(url, fetchImpl);
  cache.set(url, { doc, fetchedAt: nowMs });
  try {
    return await doc;
  } catch (error) {
    afterFailure(url, { cached, doc, nowMs });
    throw error;
  }
}

/** The keys to check a token signed with `kid`; an id missing from the cached copy asks for a newer one. */
export async function telegramKeysFor(
  kid: string | undefined,
  url: string,
  { fetchImpl, nowMs }: { fetchImpl: typeof fetch; nowMs: number },
): Promise<JwksDocument> {
  const options = { fetchImpl, nowMs };
  const keys = await loadKeys(url, { ...options, isRefresh: false });
  return kid === undefined || keys.keys.some((key) => key.kid === kid)
    ? keys
    : await loadKeys(url, { ...options, isRefresh: true });
}
