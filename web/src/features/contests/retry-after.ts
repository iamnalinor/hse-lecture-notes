import { type HttpResponse, parseRetryAfterMs } from "@iamnalinor/better-judge/contract";

export const retryAfterSeconds = (
  response: Pick<HttpResponse, "headers" | "status">,
  now = Date.now(),
): number | undefined => {
  if (response.status !== 429) {
    return undefined;
  }
  const ms = parseRetryAfterMs(response.headers.get("Retry-After"), now);
  return ms === undefined || ms <= 0 ? undefined : Math.ceil(ms / 1000);
};

export const retryAfterAt = (
  response: Pick<HttpResponse, "headers" | "status">,
  now = Date.now(),
): number | undefined => {
  const seconds = retryAfterSeconds(response, now);
  return seconds === undefined ? undefined : now + seconds * 1000;
};

export const retryAfterHint = (
  response: Pick<HttpResponse, "headers" | "status">,
  now = Date.now(),
): string | undefined => {
  const seconds = retryAfterSeconds(response, now);
  return seconds === undefined ? undefined : `Повторить через ${String(seconds)} с`;
};
