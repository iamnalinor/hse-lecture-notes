import type { SiteCheck } from "./checksums.ts";

export class IntegrityMismatch extends Error {}

export type Validator = {
  digest: string;
  etag: string;
  readAt: number;
  length: number;
};

export type CacheUse = { previous?: undefined | Validator; reread?: boolean };

const DAY = 86_400_000;
function isStrongTag(tag: unknown) {
  if (
    typeof tag !== "string" ||
    tag.length > 258 ||
    tag.length < 3 ||
    !tag.startsWith('"') ||
    !tag.endsWith('"')
  ) {
    return false;
  }
  const opaque = tag.slice(1, -1);
  for (const character of opaque) {
    if (character === '"' || character < "!" || character > "~") {
      return false;
    }
  }
  return true;
}
const isValidSize = (size: unknown) =>
  typeof size === "number" && Number.isSafeInteger(size) && size >= 0;
const entryPoints = new Set([
  "index.html",
  "ejudge/index.html",
  "ejudge/login/index.html",
  "sw.js",
]);

export function eligibleValidator(
  value: undefined | Validator,
  check: SiteCheck,
  now = Date.now(),
): undefined | Validator {
  return check.status === 200 &&
    value?.digest === check.digest &&
    isStrongTag(value.etag) &&
    isValidSize(value.length) &&
    Number.isSafeInteger(value.readAt) &&
    now >= value.readAt &&
    now - value.readAt < DAY
    ? value
    : undefined;
}

/** Paths with a usable validator that this run still reads in full: the HTML entry points and
the service worker. Every other file answers a conditional request; its validator expires
after a day, so each file is read in full at least daily. */
export function entryRereads(
  checks: SiteCheck[],
  previous: Record<string, Validator>,
  now = Date.now(),
): Set<string> {
  const reread = new Set<string>();
  for (const check of checks) {
    if (
      entryPoints.has(check.file) &&
      eligibleValidator(previous[check.path], check, now) !== undefined
    ) {
      reread.add(check.path);
    }
  }
  return reread;
}

export function networkReason(error: unknown): string {
  if (error instanceof Error) {
    if (error.name === "TimeoutError" || error.name === "AbortError") {
      return "request timed out";
    }
    const code = (error as NodeJS.ErrnoException).code;
    if (
      code !== undefined &&
      /^(?:E[A-Z_]{2,30}|CERT_[A-Z_]{2,30}|UND_ERR_[A-Z_]{2,30})$/u.test(code)
    ) {
      return code;
    }
  }
  return "network failure without further details";
}

export async function cancelBody(
  body: null | ReadableStream<Uint8Array> | ReadableStreamDefaultReader<Uint8Array>,
): Promise<void> {
  try {
    await body?.cancel();
  } catch {
    /* Cleanup must not mask the response error. */
  }
}
type Evidence = { digest: string; length: number; transferred: null | number; bytes: Buffer };
const isIdentity = (response: Response) =>
  (response.headers.get("content-encoding") ?? "identity") === "identity";
function transferSize(response: Response, length: number) {
  const header = response.headers.get("content-length");

  if (header !== null && /^\d+$/u.test(header)) {
    return Number(header);
  }
  return isIdentity(response) ? length : null;
}
export async function boundedRead(
  response: Response,
  limit: number,
  shouldCollect: boolean,
): Promise<Evidence> {
  const hasher = new Bun.CryptoHasher("sha256");

  if (response.body === null) {
    return {
      digest: hasher.digest("hex"),
      length: 0,
      transferred: transferSize(response, 0),
      bytes: Buffer.alloc(0),
    };
  }

  const parts: Uint8Array[] = [];
  const length = await readChunks(response.body.getReader(), limit, {
    hasher,
    parts: shouldCollect ? parts : undefined,
  });
  const transferred = transferSize(response, length);
  return { digest: hasher.digest("hex"), length, transferred, bytes: Buffer.concat(parts) };
}
async function readChunks(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  limit: number,
  { hasher, parts }: { hasher: Bun.CryptoHasher; parts: Uint8Array[] | undefined },
) {
  let length = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      length += value.byteLength;
      if (length > limit) {
        throw new RangeError(`response exceeds ${limit} bytes`);
      }
      hasher.update(value);
      parts?.push(value);
    }
  } finally {
    await cancelBody(reader);
    reader.releaseLock();
  }
  return length;
}

async function request(
  url: string,
  fetcher: (url: string, init?: RequestInit) => Promise<Response>,
  headers: Headers,
) {
  try {
    return await fetcher(url, { headers, redirect: "manual", signal: AbortSignal.timeout(25_000) });
  } catch (error) {
    throw new Error(`GET ${url} — ${networkReason(error)}`, { cause: error });
  }
}

export async function readEvidence(origin: string, path: string, limit: number): Promise<Evidence> {
  const url = origin + path;
  const response = await request(url, fetch, new Headers({ "Cache-Control": "no-cache" }));
  if (response.status !== 200 || response.headers.has("content-range")) {
    await cancelBody(response.body);
    throw new Error(
      `GET ${url} — HTTP ${response.status}, expected a complete response with status HTTP 200`,
    );
  }
  try {
    return await boundedRead(response, limit, true);
  } catch (error) {
    throw new Error(
      `Reading ${url} — HTTP ${response.status}, ${error instanceof RangeError ? error.message : networkReason(error)}`,
      { cause: error },
    );
  }
}

type FileResult = {
  status: number;
  length: number;
  transferred: null | number;
  validator: undefined | Validator;
};
type FetchFile = (url: string, init?: RequestInit) => Promise<Response>;
const cachedValidator = (cache: CacheUse | undefined, check: SiteCheck) =>
  cache?.reread === true ? undefined : eligibleValidator(cache?.previous, check);
export async function checkFile(
  origin: string,
  check: SiteCheck,
  ...[cache, fetcher = fetch]: [cache?: CacheUse | undefined, fetcher?: FetchFile]
): Promise<FileResult> {
  const url = origin + check.path;
  const headers = new Headers({ "Cache-Control": "no-cache" });
  // Pages gives a strong "mtime-size" ETag only to uncompressed responses.
  if (cache !== undefined) {
    headers.set("Accept-Encoding", "identity");
  }
  const cached = cachedValidator(cache, check);
  if (cached !== undefined) {
    headers.set("If-None-Match", cached.etag);
  }

  let response = await request(url, fetcher, headers);
  if (cached !== undefined && response.status === 304) {
    if (response.headers.get("etag") === cached.etag && isIdentity(response)) {
      return { status: 304, transferred: 0, length: 0, validator: cached };
    }
    headers.delete("If-None-Match");
    response = await request(url, fetcher, headers);
  }

  return await verifyResponse({ check, url, cache }, response);
}
async function verifyResponse(
  { check, url, cache }: { check: SiteCheck; url: string; cache: CacheUse | undefined },
  response: Response,
) {
  if (response.status !== check.status || response.headers.has("content-range")) {
    await cancelBody(response.body);
    throw new Error(
      `GET ${url} — HTTP ${response.status}, expected a complete response with status HTTP ${check.status}`,
    );
  }
  const result = await readResource(response, url);
  checkDigest({ check, url }, result, response);
  const etag = response.headers.get("etag") ?? "";
  const validator = { digest: check.digest, etag, readAt: Date.now(), length: result.length };
  return {
    status: response.status,
    transferred: result.transferred,
    length: result.length,
    validator:
      cache !== undefined && isIdentity(response) ? eligibleValidator(validator, check) : undefined,
  };
}
async function readResource(response: Response, url: string) {
  try {
    return await boundedRead(response, 128 * 1024 ** 2, false);
  } catch (error) {
    throw new Error(
      `Reading ${url} — HTTP ${response.status}, ${error instanceof RangeError ? error.message : networkReason(error)}`,
      { cause: error },
    );
  }
}
function checkDigest(
  { check, url }: { check: SiteCheck; url: string },
  result: Evidence,
  response: Response,
) {
  const mime = response.headers.get("content-type")?.split(";", 1)[0]?.toLowerCase();
  const isHtml = /\.html?$/iu.test(check.file);

  if (result.digest !== check.digest) {
    const html =
      mime === "text/html" && !isHtml ? "received HTML instead of the requested resource, " : "";
    throw new IntegrityMismatch(
      `SHA-256 ${url} — HTTP ${response.status}, ${html}expected ${check.digest}, received ${result.digest}`,
    );
  }
  if (mime === "text/html" && !isHtml) {
    throw new IntegrityMismatch(
      `Resource type for ${url} — HTTP ${response.status}, received HTML instead of the requested resource`,
    );
  }
}
