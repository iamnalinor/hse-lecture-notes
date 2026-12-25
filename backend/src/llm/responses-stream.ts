import type { LlmRoundResult } from "../types";

import { isNonEmpty } from "../text";
import { ResponseEofError } from "./errors";
import { parseOutput } from "./responses/output-items";
import { SseEventAccumulator } from "./responses/sse-events";
import { readSse } from "./sse-reader";

/** Item-aware SSE gate; full terminal output is validated independently of deltas. */
export async function parseResponsesSseStream(
  body: ReadableStream<Uint8Array>,
  maxResponseChars: number,
  onDelta: (delta: string) => void,
  onTruncateAbort?: () => void,
  options: { enforceProtocol?: boolean; hideText?: boolean } = {},
): Promise<LlmRoundResult> {
  const reader = body.getReader();
  const isStrict = options.enforceProtocol ?? false;
  const acc = new SseEventAccumulator({
    maxResponseChars,
    onDelta,
    onTruncateAbort,
    strict: isStrict,
    hideText: options.hideText ?? false,
  });

  const { transportFailed: hasTransportFailed } = await readSse(reader, acc);
  if (!acc.sawEvent) {
    throw new ResponseEofError();
  }

  const parsed = parseOutput(acc.finalOutput ?? acc.doneItems, isStrict);
  acc.violations.push(...parsed.violations);
  if (parsed.text.length > maxResponseChars) {
    acc.truncated = true;
  }
  acc.observedOutputChars = Math.max(
    acc.observedOutputChars,
    Math.min(parsed.text.length, maxResponseChars),
  );
  const fallbackText = options.hideText === true ? "" : parsed.text.slice(0, maxResponseChars);
  let text = isNonEmpty(acc.streamedText) ? acc.streamedText : fallbackText;
  if (isNonEmpty(parsed.refusal) && !isNonEmpty(text) && options.hideText !== true) {
    text = parsed.refusal.slice(0, maxResponseChars);
  }
  return {
    completed: acc.completed && !acc.truncated && !hasTransportFailed,
    status: acc.truncated ? "truncated" : acc.status,
    text,
    truncated: acc.truncated,
    observedOutputChars: acc.observedOutputChars,
    outputItems: parsed.outputItems,
    functionCalls: parsed.functionCalls,
    usage: acc.usage,
    responseId: acc.responseId,
    protocolViolations: [...new Set(acc.violations)],
    ...(isNonEmpty(parsed.refusal) && { refusal: parsed.refusal }),
  };
}
