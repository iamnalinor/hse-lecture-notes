import {
  createAbortError,
  isAbortError,
  isProviderError,
  type ProviderError,
  providerError,
} from "./contract.ts";

// libcurl CURLcode values for timeout and TLS verification failures.
export const CURLE_OPERATION_TIMEDOUT = 28;
const TLS_VERIFICATION_CODES = new Set([51, 60, 77, 90, 91]);

const CURL_CODE_PATTERN = /error code (\d+)/u;

export const extractCurlErrorCode = (error: unknown): null | number => {
  if (error instanceof CurlTransferError) {
    return error.code;
  }
  if (!(error instanceof Error)) {
    return null;
  }
  const match = CURL_CODE_PATTERN.exec(error.message);
  if (match === null) {
    return null;
  }
  const parsed = Number(match[1]);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
};

/** Internal worker error carrying a numeric libcurl CURLcode without any request URL or payload. */
export class CurlTransferError extends Error {
  readonly code: number;

  constructor(code: number) {
    super(`libcurl transfer failed with code ${String(code)}`);
    this.name = "CurlTransferError";
    this.code = code;
  }
}

export type WorkerFailureClassification = {
  readonly errorKind: "abort" | "offline" | "protocol" | "timeout";
  readonly retryable: boolean;
  readonly curlCode: null | number;
  readonly reason: string;
};

const classifyCurlCode = (code: number): WorkerFailureClassification => {
  if (code === CURLE_OPERATION_TIMEDOUT) {
    return {
      errorKind: "timeout",
      retryable: true,
      curlCode: code,
      reason: `curl_${String(code)}`,
    };
  }
  if (TLS_VERIFICATION_CODES.has(code)) {
    return {
      errorKind: "offline",
      retryable: false,
      curlCode: code,
      reason: `curl_${String(code)}`,
    };
  }
  return { errorKind: "offline", retryable: true, curlCode: code, reason: `curl_${String(code)}` };
};

export const classifyWorkerError = (
  error: unknown,
  cancelReason: "abort" | "timeout" | null,
): WorkerFailureClassification => {
  if (cancelReason === "abort") {
    return { errorKind: "abort", retryable: false, curlCode: null, reason: "aborted" };
  }
  if (cancelReason === "timeout") {
    return { errorKind: "timeout", retryable: true, curlCode: null, reason: "timeout" };
  }
  const curlCode = extractCurlErrorCode(error);
  if (curlCode !== null) {
    return classifyCurlCode(curlCode);
  }
  if (isAbortError(error) || (error instanceof Error && error.message.includes("aborted"))) {
    return { errorKind: "abort", retryable: false, curlCode: null, reason: "aborted" };
  }
  return { errorKind: "offline", retryable: true, curlCode: null, reason: "transport_error" };
};

export type WorkerErrorFrame = {
  readonly errorKind: "abort" | "offline" | "protocol" | "timeout";
  readonly retryable: boolean;
  readonly reason: string;
  readonly timeoutMs?: number;
};

export const errorFromWorkerFrame = (frame: WorkerErrorFrame): DOMException | ProviderError => {
  if (frame.errorKind === "abort") {
    return createAbortError();
  }
  if (frame.errorKind === "timeout") {
    return providerError(
      { kind: "timeout", retryable: frame.retryable },
      frame.reason,
      frame.timeoutMs === undefined ? { reason: frame.reason } : { timeoutMs: frame.timeoutMs },
    );
  }
  return providerError({ kind: frame.errorKind, retryable: frame.retryable }, frame.reason, {
    reason: frame.reason,
  });
};

const classifyHookMessage = (message: string): ProviderError => {
  if (/\b429\b|rate_limited|слишком много/iu.test(message)) {
    return providerError(
      { kind: "rateLimited", retryable: false },
      "relay allowance rate limited",
      {
        reason: "allowance_rate_limited",
      },
    );
  }
  if (/\b403\b|turnstile|forbidden/iu.test(message)) {
    return providerError({ kind: "forbidden", retryable: false }, "relay allowance refused", {
      reason: "allowance_refused",
    });
  }
  if (/timed?\s*out/iu.test(message)) {
    return providerError({ kind: "timeout", retryable: true }, "relay allowance timed out", {
      reason: "allowance_timeout",
    });
  }
  return providerError({ kind: "offline", retryable: true }, "relay setup failed", {
    reason: "relay_url_failed",
  });
};

export const mapHookError = (
  error: unknown,
  signal?: AbortSignal,
): DOMException | ProviderError => {
  if (signal?.aborted === true || isAbortError(error)) {
    return createAbortError();
  }
  if (isProviderError(error)) {
    return error;
  }
  return error instanceof Error
    ? classifyHookMessage(error.message)
    : providerError({ kind: "offline", retryable: true }, "relay setup failed", {
        reason: "relay_url_failed",
      });
};
