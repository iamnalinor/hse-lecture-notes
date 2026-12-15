import { readStoredAuth } from "./storage.ts";

export type ChatEnvConfig = {
  readonly apiUrl: string;
  readonly telegramClientId: string;
  readonly turnstileSiteKey: string;
};

const stripTrailingSlash = (url: string): string =>
  url.endsWith("/") ? stripTrailingSlash(url.slice(0, -1)) : url;

export const getChatEnvConfig = (): ChatEnvConfig => {
  const env = import.meta.env as Record<string, string | undefined>;
  return {
    apiUrl: stripTrailingSlash(env["VITE_CHAT_API_URL"] ?? ""),
    telegramClientId: env["VITE_TELEGRAM_CLIENT_ID"] ?? "",
    turnstileSiteKey: env["VITE_TURNSTILE_SITE_KEY"] ?? "",
  };
};

export const isChatConfigured = (): boolean => getChatEnvConfig().apiUrl !== "";

const buildHeaders = (shouldSendSession: boolean, extra?: Record<string, string>): Headers => {
  const auth = readStoredAuth();
  const headers = new Headers(extra);
  if (auth.browserToken !== null) {
    headers.set("X-Browser-Token", auth.browserToken);
  }
  if (shouldSendSession && auth.sessionToken !== null) {
    headers.set("X-Session-Token", auth.sessionToken);
  }
  return headers;
};

export type ApiResult = {
  readonly data: unknown;
  readonly ok: boolean;
  /** The wait a refusal names, in seconds: `Retry-After`, or `retryAfterSec` of the body. */
  readonly retryAfterSec: null | number;
  readonly status: number;
};

type ApiOptions = {
  /** An isolated API origin uses its own credentials instead of the configured chat's auth headers. */
  readonly apiOrigin?: string;
  /**
  `include` for a call whose response sets or needs a first-party cookie (`/v1/allowance` plants the
  one the eJudge relay reads). Every other call keeps `omit`: it must not depend on cookie state.
  */
  readonly credentials?: RequestCredentials;
  readonly shouldSendSession?: boolean;
};

// Browser timers represent delays as signed 32-bit milliseconds.
const MAX_RETRY_WAIT_MS = 2_147_483_647;

/** A positive whole number of seconds with a reachable deadline. */
const usableWait = (value: unknown, now: number): null | number => {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value <= 0) {
    return null;
  }
  const waitMs = value * 1000;
  return waitMs <= MAX_RETRY_WAIT_MS && Number.isFinite(new Date(now + waitMs).getTime())
    ? value
    : null;
};

/**
`Retry-After` is not CORS-safelisted: a page reads it from a cross-origin answer only when the server
exposes it. The `retryAfterSec` of the body says the same without depending on that.
*/
const retryAfterSeconds = (response: Response, data: unknown): null | number => {
  const now = Date.now();
  const header = response.headers.get("Retry-After");
  if (header !== null && /^\d+$/u.test(header)) {
    const fromHeader = usableWait(Number(header), now);
    if (fromHeader !== null) {
      return fromHeader;
    }
  }
  const isNamed = typeof data === "object" && data !== null && "retryAfterSec" in data;
  return usableWait(isNamed ? data.retryAfterSec : undefined, now);
};

export const apiJson = async (
  path: string,
  init: RequestInit,
  { apiOrigin, credentials = "omit", shouldSendSession = true }: ApiOptions = {},
): Promise<ApiResult> => {
  const apiUrl = apiOrigin ?? getChatEnvConfig().apiUrl;
  const response = await fetch(`${apiUrl}${path}`, {
    ...init,
    credentials,
    signal: init.signal ?? AbortSignal.timeout(30_000),
    headers:
      apiOrigin === undefined
        ? buildHeaders(shouldSendSession, init.headers as Record<string, string> | undefined)
        : new Headers(init.headers),
  });
  try {
    const data: unknown = await response.json();
    return {
      data,
      ok: response.ok,
      retryAfterSec: retryAfterSeconds(response, data),
      status: response.status,
    };
  } catch {
    return {
      data: {},
      ok: response.ok,
      retryAfterSec: retryAfterSeconds(response, {}),
      status: response.status,
    };
  }
};

/**
The server's own explanation of a failed call: message, then code, HTTP status and detail. A body
without a message (a proxy page, an old Worker) still names the status, so nothing is a bare "500".
A rate limit adds the time the server asks to wait.
*/
export const describeApiFailure = (res: {
  readonly data: unknown;
  readonly retryAfterSec: null | number;
  readonly status: number;
}): string => {
  const body = (typeof res.data === "object" && res.data !== null ? res.data : {}) as Record<
    string,
    unknown
  >;
  const text = (key: string): string | undefined =>
    typeof body[key] === "string" && body[key] !== "" ? body[key] : undefined;
  const code = text("code");
  const detail = text("detail");
  const status = `HTTP ${String(res.status)}`;
  const wait =
    res.status === 429 && res.retryAfterSec !== null && res.retryAfterSec > 0
      ? `повтори через ${String(res.retryAfterSec)} с`
      : undefined;
  const meta = [code, detail === undefined ? status : `${status}: ${detail}`, wait]
    .filter((part) => part !== undefined)
    .join(", ");
  const message = text("message");
  return message === undefined ? `Сервер ответил ошибкой (${meta})` : `${message} (${meta})`;
};
