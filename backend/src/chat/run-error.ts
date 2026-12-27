import { defined } from "../defined";
import { PUBLIC_ERROR_MESSAGES } from "../http/public-error";
import { isNonEmpty } from "../text";

/**
Public explanations use fixed strings; upstream payloads and internal exceptions stay private.
`detail` is a safe status such as `HTTP 429`. The retry button sits next to the message, so the
text names what failed and does not tell the user to try again.
*/
export function runErrorMessage(
  code: null | string,
  hasText: boolean,
  detail?: null | string,
): string {
  const reasons: Record<string, string> = {
    run_timeout: "Истекло время ожидания ответа.",
    budget_exhausted: "Для продолжения ответа не хватило доступного бюджета.",
    upstream_error: "Сервис модели вернул ошибку.",
    upstream_rate_limited: defined(PUBLIC_ERROR_MESSAGES.upstream_rate_limited),
    upstream_quota_exhausted: defined(PUBLIC_ERROR_MESSAGES.upstream_quota_exhausted),
    upstream_eof: "Соединение с моделью оборвалось.",
    upstream_incomplete: "Модель не завершила ответ.",
    upstream_refusal: "Модель отказалась отвечать на этот вопрос.",
    upstream_empty_answer: "Модель не прислала текст ответа.",
    response_protocol_invalid: "Модель вернула ответ в неожиданном формате.",
    topic_required: "Модель не установила тему чата.",
    topic_invalid: "Модель вернула некорректную тему чата.",
    internal_error: "Внутренняя ошибка сервера.",
    storage_quota_exceeded: defined(PUBLIC_ERROR_MESSAGES.storage_quota_exceeded),
    storage_unavailable: defined(PUBLIC_ERROR_MESSAGES.storage_unavailable),
    search_unavailable: defined(PUBLIC_ERROR_MESSAGES.search_unavailable),
  };
  const isKnown = code !== null && Object.hasOwn(reasons, code);
  const reason = isKnown ? defined(reasons[code]) : "Ответ не удалось завершить.";
  const parts = [isNonEmpty(detail) ? reason.replace(/\.$/u, () => ` (${detail}).`) : reason];
  if (hasText) {
    parts.push("Полученный текст сохранен.");
  }
  if (isKnown) {
    parts.push(`Код: ${code}.`);
  }
  return parts.join(" ");
}
