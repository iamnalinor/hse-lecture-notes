import { defined } from "../defined";
import { LlmUpstreamError } from "../llm/errors";

/** What a client may see about a failure: a stable code, a Russian explanation and a short safe detail. */
export type PublicError = {
  readonly status: number;
  readonly code: string;
  readonly message: string;
  readonly detail?: string;
};

export const PUBLIC_ERROR_MESSAGES: Readonly<Record<string, string>> = {
  storage_quota_exceeded:
    "Хранилище сайта исчерпало дневной лимит Cloudflare D1. Он сбрасывается в 03:00 по Москве.",
  storage_unavailable: "Хранилище сайта временно недоступно.",
  search_unavailable: "Поиск по материалам временно недоступен.",
  upstream_error: "Сервис модели вернул ошибку.",
  upstream_rate_limited: "Провайдер модели отклонил запрос: превышен лимит запросов.",
  upstream_quota_exhausted: "У провайдера модели закончился баланс или квота.",
  internal_error: "Внутренняя ошибка сервера.",
};

/** Which setting is wrong goes to the log only. */
export const CONFIGURATION_ERROR_MESSAGE =
  "Сервис временно недоступен из-за ошибки настройки сервера.";

/** A request refused by a rate limit binding (`rate-limit/limiter.ts`); `Retry-After` names the wait. */
export const RATE_LIMITED_MESSAGE = "Слишком много запросов с этого адреса за минуту.";

/** Refusals of routes that need the browser's own token, the session or a readable body. */
export const BROWSER_TOKEN_MESSAGE = "Браузер не подтвержден. Обнови страницу.";
export const SESSION_EXPIRED_MESSAGE = "Вход устарел. Войди еще раз.";
export const INVALID_JSON_MESSAGE = "Запрос поврежден. Обнови страницу и попробуй еще раз.";

const text = (err: unknown): string => (err instanceof Error ? err.message : String(err));
/** Cloudflare's own storage messages hold no user data; cut them short all the same. */
const short = (s: string): string => s.replaceAll(/\s+/gu, " ").trim().slice(0, 200);

function upstreamCode(providerCode: string): string {
  if (providerCode.endsWith("_insufficient_quota")) {
    return "upstream_quota_exhausted";
  }
  return providerCode.endsWith("_rate_limited") ? "upstream_rate_limited" : "upstream_error";
}

/**
Maps an exception to a public error. Platform failures (D1 limits, Vectorize, the model's HTTP status)
are named with their own detail; anything unknown stays a generic 500 with only the exception's type.
*/
export function classifyError(err: unknown): PublicError {
  const message = text(err);
  if (/exceeded D1'?s? .*limit|daily row (?:read|write) limit/iu.test(message)) {
    return {
      status: 503,
      code: "storage_quota_exceeded",
      message: defined(PUBLIC_ERROR_MESSAGES.storage_quota_exceeded),
      detail: short(message),
    };
  }
  if (/\bD1_[A-Z_]+|D1 DB/u.test(message)) {
    return {
      status: 503,
      code: "storage_unavailable",
      message: defined(PUBLIC_ERROR_MESSAGES.storage_unavailable),
      detail: short(message),
    };
  }
  if (
    /VECTOR_|vectorize|InferenceUpstreamError|AiError/iu.test(message) ||
    (err instanceof Error && /Ai|Vector/u.test(err.name))
  ) {
    return {
      status: 503,
      code: "search_unavailable",
      message: defined(PUBLIC_ERROR_MESSAGES.search_unavailable),
      detail: short(message),
    };
  }
  if (err instanceof LlmUpstreamError) {
    const code = upstreamCode(err.code);
    return {
      status: 502,
      code,
      message: defined(PUBLIC_ERROR_MESSAGES[code]),
      detail: `HTTP ${err.status} ${err.code}`.trim(),
    };
  }
  return {
    status: 500,
    code: "internal_error",
    message: defined(PUBLIC_ERROR_MESSAGES.internal_error),
    detail: err instanceof Error ? err.name : typeof err,
  };
}
