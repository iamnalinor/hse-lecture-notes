/** Only positively identified infrastructure failures may delay the owner's alert. */
export class Unavailable extends Error {}
export class TransientError extends Unavailable {
  readonly retryAfterMs: number;
  constructor(
    message: string,
    { retryAfterMs = 0, cause }: ErrorOptions & { retryAfterMs?: number } = {},
  ) {
    super(message, { cause });
    this.retryAfterMs = retryAfterMs;
  }
}

export const verificationDeadline = Date.now() + 8 * 60_000;

export function remainingMs(limit = Infinity): number {
  const ms = Math.min(limit, verificationDeadline - Date.now());
  if (ms <= 0) {
    throw new Unavailable("Verification deadline reached");
  }
  return ms;
}

export function timeout(limit?: number): AbortSignal {
  return AbortSignal.timeout(remainingMs(limit));
}

type Sleep = (ms: number) => Promise<unknown>;
export async function pause(ms: number, sleep: Sleep = Bun.sleep): Promise<void> {
  if (ms >= verificationDeadline - Date.now()) {
    throw new Unavailable("Retry would exceed the verification deadline");
  }
  await sleep(ms);
}

function retryAfter(headers: Headers) {
  const value = headers.get("Retry-After");
  if (value === null) {
    return 0;
  }
  const ms = /^\d+$/u.test(value) ? Number(value) * 1000 : Date.parse(value) - Date.now();
  return Number.isNaN(ms) ? 0 : Math.max(0, ms);
}

function githubDelay(headers: Headers, status: number, wait: number) {
  const isExhausted = headers.get("X-RateLimit-Remaining") === "0";
  if (status === 403 && !isExhausted && wait === 0) {
    return null;
  }
  const reset = headers.get("X-RateLimit-Reset") ?? "";
  const untilReset = isExhausted && /^\d+$/u.test(reset) ? Number(reset) * 1000 - Date.now() : 0;
  const delay = Math.max(wait, untilReset);
  // GitHub asks clients to wait at least a minute for a secondary limit without a reset.
  return delay === 0 && (status === 403 || status === 429) ? 60_000 : delay;
}

/** Minimum delay in milliseconds, or null when the response is final. */
function httpRetryDelay({ headers, status }: Response, isGitHub: boolean): null | number {
  const isTransient = status === 429 || status >= 500 || status === (isGitHub ? 403 : 408);
  if (!isTransient) {
    return null;
  }
  const wait = retryAfter(headers);
  return isGitHub ? githubDelay(headers, status, wait) : wait;
}

export function httpFailure(response: Response, message: string, isGitHub = false): Error {
  const retryAfterMs = httpRetryDelay(response, isGitHub);
  if (retryAfterMs !== null) {
    return new TransientError(message, { retryAfterMs });
  }
  return isGitHub ? new Unavailable(message) : new Error(message);
}

// Bun fetch reports a code directly. Node fetch wraps the socket or resolver error in cause.
const transientCodes = new Set([
  "ECONNRESET",
  "ECONNREFUSED",
  "ECONNABORTED",
  "EPIPE",
  "ETIMEDOUT",
  "EHOSTUNREACH",
  "ENETUNREACH",
  "EAI_AGAIN",
  "ENOTFOUND",
  "ETIMEOUT",
  "ESERVFAIL",
  "EREFUSED",
  "DNS_ENOTFOUND",
  "DNS_ETIMEOUT",
  "DNS_ESERVFAIL",
  "DNS_EREFUSED",
  "DNS_ECONNREFUSED",
  "UND_ERR_SOCKET",
  "UND_ERR_CONNECT_TIMEOUT",
  "UND_ERR_HEADERS_TIMEOUT",
  "UND_ERR_BODY_TIMEOUT",
  "ERR_STREAM_PREMATURE_CLOSE",
]);

export function transportFailure(message: string, cause: unknown): Error {
  if (cause instanceof Unavailable) {
    return cause;
  }
  const error = cause as NodeJS.ErrnoException | null;
  const code = error?.code ?? (error?.cause as NodeJS.ErrnoException | undefined)?.code;
  return (cause instanceof DOMException && cause.name === "TimeoutError") ||
    (code !== undefined && transientCodes.has(code))
    ? new TransientError(message, { cause })
    : new Error(message, { cause });
}

export const siteAttempts = 6;
export function backoff(round: number, isSite = false): number {
  // Even with maximum jitter, six 55 s reads and all five pauses use at most 446.25 s.
  const base = (isSite ? 3000 : 1000) * 2 ** round;
  return base + Math.floor((Math.random() * base) / 4);
}

export async function retryNetwork<T>(
  operation: (round: number) => Promise<T>,
  { site = false, sleep }: { site?: boolean; sleep?: Sleep } = {},
): Promise<T> {
  const attempts = site ? siteAttempts : 3;
  for (let round = 0; ; round++) {
    remainingMs();
    try {
      return await operation(round);
    } catch (error) {
      if (!(error instanceof TransientError) || round + 1 >= attempts) {
        throw error;
      }
      const delay = Math.max(error.retryAfterMs, backoff(round, site));
      if (Date.now() + delay >= verificationDeadline) {
        throw error;
      }
      await pause(delay, sleep);
    }
  }
}
