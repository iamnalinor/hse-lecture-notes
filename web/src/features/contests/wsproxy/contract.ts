const ERROR_KINDS = [
  "offline",
  "timeout",
  "sessionExpired",
  "invalidCredentials",
  "forbidden",
  "notFound",
  "contestNotRunning",
  "rateLimited",
  "protocol",
  "submitOutcomeUnknown",
] as const;

export type ProviderErrorKind = (typeof ERROR_KINDS)[number];

export type ProviderError = Error & {
  readonly kind: ProviderErrorKind;
  readonly retryable: boolean;
  readonly userMessage?: string;
};

export type FailureDetail = (
  | { readonly httpStatus: number }
  | { readonly reason: string }
  | { readonly timeoutMs: number }
) & { readonly userMessage?: string };

type Failure =
  | { readonly kind: "submitOutcomeUnknown"; readonly retryable: false }
  | {
      readonly kind: Exclude<ProviderErrorKind, "submitOutcomeUnknown">;
      readonly retryable: boolean;
    };

export type HttpRequest = {
  readonly isReadOnly?: boolean;
  readonly method: "GET" | "POST";
  readonly url: string;
  readonly headers?: Readonly<Record<string, string>>;
  readonly body?: FormData | URLSearchParams;
  readonly timeoutMs?: number;
};

export type HttpResponse = {
  readonly status: number;
  /** Transports strip the query and fragment before exposing this URL. */
  readonly url: string;
  readonly headers: Pick<Headers, "entries" | "get" | "has">;
  readonly text: () => Promise<string>;
  readonly bytes: () => Promise<Uint8Array>;
};

export type Transport = {
  readonly kind: "ext" | "fetch" | "wsproxy";
  readonly send: (request: HttpRequest, signal?: AbortSignal) => Promise<HttpResponse>;
};

export type RecycleOptions = {
  /** Recycle only sessions bound to this origin, or all origins when omitted. */
  readonly origin?: string;
  /** Drop persisted cookies for the recycled session(s) instead of carrying them forward. */
  readonly clearCookies?: boolean;
};

export type WsproxyTransport = Transport & {
  readonly kind: "wsproxy";
  readonly recycle: (options?: RecycleOptions) => Promise<void>;
  readonly dispose: () => void;
};

type LogEntry = (message: string, fields?: Readonly<Record<string, unknown>>) => void;

export type Logger = {
  readonly debug: LogEntry;
  readonly warn: LogEntry;
  readonly error: LogEntry;
};

const discard: LogEntry = () => undefined;

export const noopLogger: Logger = { debug: discard, warn: discard, error: discard };

const failureMessage = (kind: ProviderErrorKind, detail?: FailureDetail): string => {
  if (detail === undefined) {
    return kind;
  }
  if ("reason" in detail) {
    return `${kind} (${detail.reason})`;
  }
  return "httpStatus" in detail
    ? `${kind} (HTTP ${String(detail.httpStatus)})`
    : `${kind} (${String(detail.timeoutMs)} ms)`;
};

/**
Builds an error structurally compatible with `@iamnalinor/better-judge/contract`.
Only numeric details and safe machine-readable codes belong in the message.
*/
export const providerError = (
  failure: Failure,
  cause: unknown,
  detail?: FailureDetail,
): ProviderError =>
  Object.assign(new Error(failureMessage(failure.kind, detail), { cause }), {
    kind: failure.kind,
    retryable: failure.retryable,
    ...(detail?.userMessage !== undefined && { userMessage: detail.userMessage }),
  });

const isErrorKind = (value: unknown): value is ProviderErrorKind =>
  ERROR_KINDS.some((kind) => kind === value);

export const isProviderError = (error: unknown): error is ProviderError =>
  error instanceof Error &&
  "kind" in error &&
  isErrorKind(error.kind) &&
  (!("userMessage" in error) || typeof error.userMessage === "string") &&
  "cause" in error &&
  "retryable" in error &&
  typeof error.retryable === "boolean" &&
  (error.kind !== "submitOutcomeUnknown" || !error.retryable);

export const createAbortError = (): DOMException =>
  new DOMException("The operation was aborted.", "AbortError");

export const isAbortError = (error: unknown): boolean =>
  (error instanceof Error || error instanceof DOMException) && error.name === "AbortError";
