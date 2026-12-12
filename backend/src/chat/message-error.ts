import type { ChatStreamFrame } from "../types";

import { rateLimitHeaders } from "../rate-limit/limiter";

export function messageError(
  status: number,
  code: string,
  message: string,
  extra: Partial<
    Pick<
      Extract<ChatStreamFrame, { type: "error" }>,
      "block" | "maxQuestionChars" | "retryAfterSec"
    >
  > = {},
): Response {
  const headers =
    status === 429 && extra.retryAfterSec !== undefined
      ? rateLimitHeaders(extra.retryAfterSec)
      : new Headers();
  headers.set("Cache-Control", "no-store");
  return Response.json({ type: "error", code, message, ...extra }, { status, headers });
}

/** Thrown while validating a new request, to answer with `response` instead of admitting the run. */
export class MessageValidationError extends Error {
  constructor(readonly response: Response) {
    super("Message validation failed");
  }
}
