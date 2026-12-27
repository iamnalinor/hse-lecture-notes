import type { LlmRoundRequest, LlmRoundResult, LlmTool } from "../../types";
import type { RoundContext } from "./state";

import { logEvent } from "../../logger";
import { computeRoundCostMicros, estimateUncertainRoundCostMicros } from "../../pricing";
import { checkpointRound } from "../../quotas/checkpoint";
import { isNonEmpty } from "../../text";
import { METADATA_TOOL_NAMES } from "../metadata-tools";
import { handleAnswerRoundCalls, TOOL_NAMES } from "./tool-calls";

/** `continue`: run the next round; `stop`: the turn is over (the reason is in the turn state). */
export type RoundOutcome = "continue" | "stop";

/**
One key for every chat request: they all start with the same instructions and tools, and the traffic is far below
the rate at which one key spills over to other machines.
*/
const CHAT_PROMPT_CACHE_KEY = "hse-chat";

/** Every round offers the whole tool list: the request prefix stays the same, so it stays cached. */
function toolSelection(
  tools: LlmTool[],
  isForced: boolean,
): Pick<LlmRoundRequest, "toolChoice" | "tools"> {
  return { tools, toolChoice: isForced ? "none" : "auto" };
}

/** What to add so that the next round's text starts a new paragraph. */
function paragraphBreakAfter(text: string): string {
  if (text === "" || text.endsWith("\n\n")) {
    return "";
  }
  return text.endsWith("\n") ? "\n" : "\n\n";
}

/**
Sends one request to the model, streaming its text to the student. Returns the response and the
text this round added to the answer.
*/
async function requestModelRound(
  c: RoundContext,
  isForced: boolean,
): Promise<{ result: LlmRoundResult; roundText: string }> {
  const { p, s } = c;
  const { route, policy } = p;
  let roundText = "";
  const separator = paragraphBreakAfter(s.text);
  const appendText = (delta: string) => {
    if (!isNonEmpty(delta)) {
      return;
    }
    if (!isNonEmpty(roundText) && isNonEmpty(separator)) {
      s.text += separator;
      p.sendFrame({ type: "delta", text: separator });
    }
    roundText += delta;
    s.text += delta;
    p.sendFrame({ type: "delta", text: delta });
  };
  s.estimatedPromptChars = c.instructions.length + JSON.stringify(s.input).length;
  s.pendingRequest = true;
  s.roundStartChars = s.text.length;
  const result = await p.provider.runRound({
    model: route.model,
    effort: route.effort,
    instructions: c.instructions,
    // The turn keeps adding to its input; the request keeps what it was sent with.
    input: [...s.input],
    ...toolSelection(c.tools, isForced),
    parallelToolCalls: true,
    promptCacheKey: CHAT_PROMPT_CACHE_KEY,
    maxResponseChars: Math.max(0, policy.maxResponseChars - s.text.length - separator.length),
    signal: c.signal,
    onDelta: appendText,
  });
  s.pendingRequest = false;
  if (!isNonEmpty(roundText) && isNonEmpty(result.text)) {
    appendText(result.text);
  }
  s.rounds++;
  return { result, roundText };
}

/** Adds the round's tokens and cost to the turn; without usage the cost is estimated and uncertain. */
function recordRoundUsage(
  c: RoundContext,
  n: number,
  result: LlmRoundResult,
  roundText: string,
): void {
  const { p, s } = c;
  const { route } = p;
  if (result.usage === null) {
    s.uncertain = true;
    s.cost += estimateUncertainRoundCostMicros(
      route,
      s.estimatedPromptChars,
      JSON.stringify(result.outputItems).length + (result.observedOutputChars ?? roundText.length),
    );
  } else {
    s.cost += computeRoundCostMicros(route, result.usage);
    s.inputTokens += result.usage.inputTokens;
    s.cachedTokens += result.usage.cachedTokens;
    s.cacheWriteTokens += result.usage.cacheWriteTokens;
    s.outputTokens += result.usage.outputTokens;
  }
  const droppedThinkingBlocks = result.droppedThinkingBlocks ?? 0;
  logEvent(droppedThinkingBlocks === 0 && result.completed ? "info" : "warn", "llm_round", {
    runId: p.runId,
    provider: c.prepared.provenance.provider,
    round: n,
    model: route.model,
    effort: route.effort,
    responseId: result.responseId,
    completed: result.completed,
    status: result.status,
    usage: result.usage,
    droppedThinkingBlocks,
  });
}

/** The error code when the response cannot be used, else null. */
function responseError(c: RoundContext, result: LlmRoundResult, isForced: boolean): null | string {
  if (isNonEmpty(result.refusal)) {
    return "upstream_refusal";
  }
  if (!result.completed || result.truncated) {
    return "upstream_incomplete";
  }
  const calls = result.functionCalls;
  const hasBadCalls = calls.some(
    (call) =>
      !isNonEmpty(call.callId) ||
      (!TOOL_NAMES.has(call.name) && !METADATA_TOOL_NAMES.has(call.name)) ||
      c.s.seenCallIds.has(call.callId),
  );
  return hasBadCalls ||
    (result.protocolViolations?.length ?? 0) !== 0 ||
    new Set(calls.map((call) => call.callId)).size !== calls.length ||
    (isForced && calls.length > 0)
    ? "response_protocol_invalid"
    : null;
}

/**
A round that answers: runs its tool calls. The round is the final answer when it has text, no
document tool calls and the provider is not waiting for the results to go on. A round without any
calls that is not the final answer is an empty one; the text shown before it stays unfinished.
*/
async function handleAnswerRound(
  c: RoundContext,
  result: LlmRoundResult,
  roundText: string,
): Promise<RoundOutcome> {
  const { s } = c;
  const calls = result.functionCalls;
  const isAnswer =
    Boolean(roundText.trim()) &&
    calls.every((call) => !TOOL_NAMES.has(call.name)) &&
    result.awaitsToolResults !== true;
  await handleAnswerRoundCalls(c, calls);
  if (isAnswer && !c.signal.aborted) {
    s.finalStatus = "done";
    return "stop";
  }
  if (calls.length === 0) {
    s.errorCode = "upstream_empty_answer";
    return "stop";
  }
  return "continue";
}

/** Saves progress and tops up the reservation; the turn stops when the budget no longer allows another round. */
async function checkpoint(c: RoundContext): Promise<void> {
  const { p, s } = c;
  const cp = await checkpointRound(p.db, p.policy, {
    runId: p.runId,
    tier: p.tier,
    bucket: p.bucket,
    currentReservedMicros: s.reserve,
    cumulativeActualMicros: s.cost,
    inputTokens: s.inputTokens,
    cachedTokens: s.cachedTokens,
    cacheWriteTokens: s.cacheWriteTokens,
    outputTokens: s.outputTokens,
    toolRounds: s.rounds,
    toolCalls: s.toolCalls,
    nowMs: Date.now(),
  });
  s.reserve = cp.updatedReservedMicros;
  s.canContinue = cp.canContinueToolRounds;
  if (cp.isOutOfBudget) {
    s.errorCode = "budget_exhausted";
  }
}

export async function playRound(c: RoundContext, n: number): Promise<RoundOutcome> {
  const { p, s } = c;
  const isForced =
    n === p.policy.maxToolRounds ||
    s.toolCalls >= p.policy.maxToolCalls ||
    c.runner.isOutputBudgetExhausted;

  const { result, roundText } = await requestModelRound(c, isForced);
  recordRoundUsage(c, n, result, roundText);

  const error = responseError(c, result, isForced);
  if (isNonEmpty(error)) {
    s.errorCode = error;
    return "stop";
  }
  const calls = result.functionCalls;
  for (const call of calls) {
    s.seenCallIds.add(call.callId);
  }
  s.input.push(...result.outputItems);
  s.newItems.push(...result.outputItems);

  const outcome = await handleAnswerRound(c, result, roundText);
  if (outcome === "stop" || n === p.policy.maxToolRounds || c.signal.aborted) {
    return "stop";
  }
  await checkpoint(c);
  return "continue";
}
