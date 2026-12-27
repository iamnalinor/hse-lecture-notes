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
  options: { enforceProtocol?: boolean } = {},
): Promise<LlmRoundResult> {
  const reader = body.getReader();
  const isStrict = options.enforceProtocol ?? false;
  const acc = new SseEventAccumulator({
    maxResponseChars,
    onDelta,
    onTruncateAbort,
    strict: isStrict,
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
  // Before the final length is counted: the tail the deltas did not deliver is sent within what is left.
  acc.reconcile(parsed.text);
  acc.observedOutputChars = Math.max(
    acc.observedOutputChars,
    Math.min(parsed.text.length, maxResponseChars),
  );
  let text = isNonEmpty(acc.streamedText)
    ? acc.streamedText
    : parsed.text.slice(0, maxResponseChars);
  if (isNonEmpty(parsed.refusal) && !isNonEmpty(text)) {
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
