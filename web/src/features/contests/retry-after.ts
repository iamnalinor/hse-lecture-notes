import type { HttpResponse } from "@iamnalinor/better-judge/contract";

const HTTP_DATE = /^[A-Z][a-z]{2}, \d{2} [A-Z][a-z]{2} \d{4} \d{2}:\d{2}:\d{2} GMT$/u;

export const retryAfterHint = (
  response: Pick<HttpResponse, "headers" | "status">,
  now = Date.now(),
): string | undefined => {
  const header = response.status === 429 ? response.headers.get("Retry-After")?.trim() : undefined;
  if (header === undefined) {
    return undefined;
  }
  const fromDate = HTTP_DATE.test(header) ? Math.ceil((Date.parse(header) - now) / 1000) : NaN;
  const seconds = /^\d+$/u.test(header) ? Number(header) : fromDate;
  return Number.isSafeInteger(seconds) && seconds > 0
    ? `Повторить через ${String(seconds)} с`
    : undefined;
};
