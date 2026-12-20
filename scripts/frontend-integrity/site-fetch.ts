import type { SiteCheck } from "./checksums.ts";

export class IntegrityMismatch extends Error {}

export type Validator = {
  digest: string;
  etag: string;
  readAt: number;
  length: number;
};

export type CacheUse = { previous?: Validator | undefined; reread?: boolean };

const DAY = 86_400_000;
const strongTag = /^"[\x21\x23-\x7e]{1,256}"$/u;
const entryPoints = new Set(["index.html", "ejudge/index.html", "ejudge/login/index.html", "sw.js"]);

export function eligibleValidator(
  value: Validator | undefined,
  check: SiteCheck,
  now = Date.now(),
) {
  return check.status === 200 &&
    value !== undefined &&
    value.digest === check.digest &&
    strongTag.test(value.etag) &&
    Number.isSafeInteger(value.length) &&
    value.length >= 0 &&
    Number.isSafeInteger(value.readAt) &&
    now >= value.readAt &&
    now - value.readAt < DAY
    ? value
    : undefined;
}

const secureRandom = () => crypto.getRandomValues(new Uint32Array(1))[0]! / 2 ** 32;

/** Byte budget of the random reread per run. Runs every 5 minutes, so 2 MiB is ~17 GB a month
 * against the 100 GB soft limit of Pages. Every validator also expires after a day, so each
 * file is read in full at least daily regardless of the sample. */
export const rereadBudget = 2 * 1024 ** 2;

/** Paths with a usable validator that this run must still read in full: the HTML entry
 * points and the service worker always, plus a fresh random 10-15% of the rest, as many of
 * them as fit into `budget` bytes. */
export function rereadSample(
  checks: SiteCheck[],
  previous: Record<string, Validator>,
  random: () => number = secureRandom,
  now = Date.now(),
  budget = rereadBudget,
) {
  const reread = new Set<string>();
  const pool: { path: string; length: number }[] = [];
  for (const check of checks) {
    const validator = eligibleValidator(previous[check.path], check, now);
    if (!validator) continue;
    if (entryPoints.has(check.file)) reread.add(check.path);
    else pool.push({ path: check.path, length: validator.length });
  }
  const count = Math.ceil((0.1 + 0.05 * random()) * pool.length);
  let bytes = 0;
  let taken = 0;
  for (let index = 0; index < pool.length && taken < count; index++) {
    const pick = index + Math.floor(random() * (pool.length - index));
    [pool[index], pool[pick]] = [pool[pick]!, pool[index]!];
    const { path, length } = pool[index]!;
    if (bytes + length > budget) continue;
    bytes += length;
    taken++;
    reread.add(path);
  }
  return reread;
}

export function networkReason(error: unknown): string {
  if (error instanceof Error) {
    if (error.name === "TimeoutError" || error.name === "AbortError")
      return "истекло время ожидания";
    const code = (error as NodeJS.ErrnoException).code;
    if (code && /^(?:E[A-Z_]{2,30}|CERT_[A-Z_]{2,30}|UND_ERR_[A-Z_]{2,30})$/u.test(code))
      return code;
  }
  return "сетевой сбой без дополнительной диагностики";
}

export async function boundedRead(response: Response, limit: number, collect: boolean) {
  const hasher = new Bun.CryptoHasher("sha256");
  const parts: Uint8Array[] = [];
  let length = 0;
  if (response.body) {
    const reader = response.body.getReader();
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        length += value.byteLength;
        if (length > limit) throw new RangeError(`размер ответа превышает ${limit} байт`);
        hasher.update(value);
        if (collect) parts.push(value);
      }
    } finally {
      await reader.cancel().catch(() => undefined);
      reader.releaseLock();
    }
  }
  const header = response.headers.get("content-length");
  const encoding = response.headers.get("content-encoding") ?? "identity";
  const transferred =
    header !== null && /^\d+$/u.test(header)
      ? Number(header)
      : encoding === "identity"
        ? length
        : null;
  return { digest: hasher.digest("hex"), length, transferred, bytes: Buffer.concat(parts) };
}

async function request(
  url: string,
  fetcher: (url: string, init?: RequestInit) => Promise<Response>,
  headers: Headers,
) {
  try {
    return await fetcher(url, { headers, redirect: "manual", signal: AbortSignal.timeout(25_000) });
  } catch (error) {
    throw new Error(`GET ${url} — ${networkReason(error)}`);
  }
}

export async function readEvidence(origin: string, path: string, limit: number) {
  const url = origin + path;
  const response = await request(url, fetch, new Headers({ "Cache-Control": "no-cache" }));
  if (response.status !== 200 || response.headers.has("content-range")) {
    await response.body?.cancel().catch(() => undefined);
    throw new Error(`GET ${url} — HTTP ${response.status}, ожидался полный ответ HTTP 200`);
  }
  try {
    return await boundedRead(response, limit, true);
  } catch (error) {
    throw new Error(
      `Чтение ${url} — HTTP ${response.status}, ${error instanceof RangeError ? error.message : networkReason(error)}`,
    );
  }
}

export async function checkFile(
  origin: string,
  check: SiteCheck,
  cache?: CacheUse,
  fetcher: (url: string, init?: RequestInit) => Promise<Response> = fetch,
) {
  const url = origin + check.path;
  const headers = new Headers({ "Cache-Control": "no-cache" });
  // Pages gives a strong "mtime-size" ETag only to uncompressed responses.
  if (cache) headers.set("Accept-Encoding", "identity");
  const cached = cache?.reread ? undefined : eligibleValidator(cache?.previous, check);
  if (cached) headers.set("If-None-Match", cached.etag);

  let response = await request(url, fetcher, headers);
  if (response.status === 304 && cached) {
    if (
      response.headers.get("etag") === cached.etag &&
      (response.headers.get("content-encoding") ?? "identity") === "identity"
    ) {
      return { status: 304, transferred: 0, length: 0, validator: cached };
    }
    headers.delete("If-None-Match");
    response = await request(url, fetcher, headers);
  }

  if (response.status !== check.status || response.headers.has("content-range")) {
    await response.body?.cancel().catch(() => undefined);
    throw new Error(
      `GET ${url} — HTTP ${response.status}, ожидался полный ответ HTTP ${check.status}`,
    );
  }
  const mime = response.headers.get("content-type")?.split(";", 1)[0]?.toLowerCase();
  const isHtml = /\.html?$/iu.test(check.file);
  let result: Awaited<ReturnType<typeof boundedRead>>;
  try {
    result = await boundedRead(response, 128 * 1024 ** 2, false);
  } catch (error) {
    throw new Error(
      `Чтение ${url} — HTTP ${response.status}, ${error instanceof RangeError ? error.message : networkReason(error)}`,
    );
  }
  if (result.digest !== check.digest) {
    const html = mime === "text/html" && !isHtml ? "получен HTML вместо ресурса, " : "";
    throw new IntegrityMismatch(
      `SHA-256 ${url} — HTTP ${response.status}, ${html}expected ${check.digest}, received ${result.digest}`,
    );
  }
  if (mime === "text/html" && !isHtml) {
    throw new IntegrityMismatch(`Тип ресурса ${url} — HTTP ${response.status}, получен HTML вместо ресурса`);
  }
  const etag = response.headers.get("etag") ?? "";
  const validator = { digest: check.digest, etag, readAt: Date.now(), length: result.length };
  return {
    status: response.status,
    transferred: result.transferred,
    length: result.length,
    validator:
      cache && (response.headers.get("content-encoding") ?? "identity") === "identity"
        ? eligibleValidator(validator, check)
        : undefined,
  };
}
