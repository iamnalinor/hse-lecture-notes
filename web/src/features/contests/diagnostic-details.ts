import { type HttpRequest, isProviderError } from "@iamnalinor/better-judge/contract";

import { exceptionText, localDetailOf, redactDiagnostic } from "./local-diagnostic.ts";

const TRANSPORT_CODES = new Set([
  "allowance_rate_limited",
  "allowance_refused",
  "allowance_timeout",
  "invalid_assets_url",
  "invalid_relay_url",
  "invalid_request_url",
  "relay_not_configured",
  "relay_url_failed",
  "transport_disposed",
  "transport_error",
  "wasm_load_failed",
  "worker_crashed",
  "worker_message_error",
  "worker_not_ready",
]);
const NUMERIC_TRANSPORT_DETAIL =
  /^(?:curl_[1-9]\d{0,2}|\d{1,6} ms|(?:POST \/v1\/allowance · )?HTTP [1-5]\d{2})$/u;
const BROWSER_MESSAGE = new Set([
  "Failed to fetch",
  "Load failed",
  "NetworkError when attempting to fetch resource.",
]);

const browserCode = (error: unknown): string => {
  if (error instanceof DOMException && error.name === "AbortError") {
    return "AbortError: запрос отменен";
  }
  if (error instanceof DOMException && error.name === "TimeoutError") {
    return "TimeoutError: истекло время ожидания запроса";
  }
  if (error instanceof TypeError && BROWSER_MESSAGE.has(error.message)) {
    return error.message;
  }
  return "Безопасная диагностика ошибки недоступна";
};

export const transportCode = (error: unknown): string => {
  if (!isProviderError(error)) {
    return browserCode(error);
  }
  const detail = error.message.slice(error.kind.length + 2, -1);
  return error.message === `${error.kind} (${detail})` &&
    (TRANSPORT_CODES.has(detail) || NUMERIC_TRANSPORT_DETAIL.test(detail))
    ? error.message
    : error.kind;
};

export const browserMessage = (error: unknown, request?: HttpRequest): string => {
  const detail = exceptionText(error, request);
  if (detail !== undefined) {
    return detail;
  }
  return error instanceof Error && error.name !== "" ? error.name : browserCode(error);
};

export const transportMessage = (error: unknown, request?: HttpRequest): string => {
  if (!isProviderError(error)) {
    return browserMessage(error, request);
  }
  const prefix = `${error.kind} (`;
  const detail = localDetailOf(error);
  if (detail !== undefined) {
    return `${error.kind} (${redactDiagnostic(detail, request)})`;
  }
  if (error.message.startsWith(prefix) && error.message.endsWith(")")) {
    return `${prefix}${redactDiagnostic(error.message.slice(prefix.length, -1), request)})`;
  }
  return browserMessage(error, request);
};
