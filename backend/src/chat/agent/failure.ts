import type { AgentLoopParams, TurnState } from "./state";

import { classifyError } from "../../http/public-error";
import { LlmUpstreamError, ResponseEofError } from "../../llm/errors";
import { logEvent } from "../../logger";
import { estimateUncertainRoundCostMicros } from "../../pricing";

function errorCodeOf(error: unknown): string {
  return error instanceof ResponseEofError ? "upstream_eof" : classifyError(error).code;
}

/**
Records an exception that ended the turn: charges an estimate for a request whose outcome is
unknown, picks the error code, and decides whether the partial answer is kept (`incomplete`)
or the run failed (`error`).
*/
export function recordTurnFailure(
  p: AgentLoopParams,
  s: TurnState,
  error: unknown,
  runSignal: AbortSignal,
): void {
  const isUnknownRequest =
    s.pendingRequest && !(error instanceof LlmUpstreamError && error.status < 500);
  const roundCost = isUnknownRequest
    ? estimateUncertainRoundCostMicros(
        p.route,
        s.estimatedPromptChars,
        s.text.length - s.roundStartChars,
      )
    : 0;
  const upstream = error instanceof LlmUpstreamError ? error : null;
  Object.assign(s, {
    uncertain: s.uncertain || isUnknownRequest,
    cost: s.cost + roundCost,
    errorCode: errorCodeOf(error),
    errorDetail: upstream === null ? null : `HTTP ${upstream.status}`,
  });
  if (!runSignal.aborted) {
    logEvent("error", "agent_run_exception", {
      runId: p.runId,
      threadId: p.threadId,
      code: s.errorCode,
      upstreamStatus: upstream?.status,
      upstream: upstream?.diagnostics,
      detail: classifyError(error).detail,
    });
  }
  Object.assign(s, { finalStatus: s.text.trim() === "" ? "error" : "incomplete" });
}
