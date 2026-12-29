import type { SiteCheck } from "./checksums.ts";

import { httpFailure, retryNetwork, timeout, transportFailure } from "./retry.ts";

export class IntegrityMismatch extends Error {}

export type Validator = {
  digest: string;
  etag: string;
  readAt: number;
  length: number;
};

export type CacheUse = { previous?: undefined | Validator; reread?: boolean; fresh?: boolean };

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
  fetcher: FetchFile,
  { headers, fresh = false }: { headers: Headers; fresh?: boolean | undefined },
) {
  try {
    // In Bun, keepalive: false bypasses the pool even for the outgoing request.
    return await fetcher(url, {
      headers,
      redirect: "manual",
      signal: timeout(55_000),
      keepalive: !fresh,
    });
  } catch (error) {
    throw transportFailure(`GET ${url} — ${networkReason(error)}`, error);
  }
}

async function requireStatus(response: Response, url: string, expected: number) {
  if (response.status === expected && !response.headers.has("content-range")) {
    return;
  }

  await cancelBody(response.body);
  throw httpFailure(
    response,
    `GET ${url} — HTTP ${response.status}, expected a complete response with status HTTP ${expected}`,
  );
}

async function requireResourceType(response: Response, url: string, file = url) {
  // The MIME type is already evidence even if the body subsequently stalls.
  const mime = response.headers.get("content-type")?.split(";", 1)[0]?.trim().toLowerCase();
  if (mime !== "text/html" || /\.html?$/iu.test(file)) {
    return;
  }
  await cancelBody(response.body);
  throw new IntegrityMismatch(
    `Resource type for ${url} — HTTP ${response.status}, received HTML instead of the requested resource`,
  );
}

export async function readEvidenceOnce(
  url: string,
  limit: number,
  isFresh: boolean,
): Promise<Evidence> {
  const headers = new Headers({ "Cache-Control": "no-cache" });
  const response = await request(url, fetch, { headers, fresh: isFresh });
  await requireStatus(response, url, 200);
  await requireResourceType(response, url);
  return await readResource(response, url, limit);
}

export async function readEvidence(origin: string, path: string, limit: number): Promise<Evidence> {
  return await retryNetwork(
    async (round) => await readEvidenceOnce(origin + path, limit, round > 0),
    { site: true },
  );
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

  let response = await request(url, fetcher, { headers, fresh: cache?.fresh });
  if (cached !== undefined && response.status === 304) {
    // A 304 updates stored metadata, so HTML here contradicts the cached file.
    await requireResourceType(response, url, check.file);
    if (response.headers.get("etag") === cached.etag && isIdentity(response)) {
      return { status: 304, transferred: 0, length: 0, validator: cached };
    }
    headers.delete("If-None-Match");
    response = await request(url, fetcher, { headers, fresh: true });
  }

  return await verifyResponse({ check, url, cache }, response);
}
async function verifyResponse(
  { check, url, cache }: { check: SiteCheck; url: string; cache: CacheUse | undefined },
  response: Response,
) {
  await requireStatus(response, url, check.status);
  await requireResourceType(response, url, check.file);
  const result = await readResource(response, url);
  if (result.digest !== check.digest) {
    throw new IntegrityMismatch(
      `SHA-256 ${url} — HTTP ${response.status}, expected ${check.digest}, received ${result.digest}`,
    );
  }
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
async function readResource(response: Response, url: string, limit?: number) {
  try {
    return await boundedRead(response, limit ?? 128 * 1024 ** 2, limit !== undefined);
  } catch (error) {
    throw transportFailure(
      `Reading ${url} — HTTP ${response.status}, ${error instanceof RangeError ? error.message : networkReason(error)}`,
      error,
    );
  }
}
