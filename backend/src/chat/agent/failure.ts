import type { AgentLoopParams, TurnState } from "./state";

import { classifyError } from "../../http/public-error";
import { CodexAuthError } from "../../llm/codex-auth";
import { LlmUpstreamError } from "../../llm/responses-stream";
import { ProxyConnectError, ResponseEofError } from "../../llm/socks5-fetch";
import { logEvent } from "../../logger";
import { estimateUncertainRoundCostMicros } from "../../pricing";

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
  const isProxy = error instanceof ProxyConnectError;
  const isUnknownRequest =
    s.pendingRequest &&
    !isProxy &&
    !(error instanceof CodexAuthError) &&
    !(error instanceof LlmUpstreamError && error.status < 500);
  s.uncertain ||= isUnknownRequest;
  if (isUnknownRequest) {
    s.cost += estimateUncertainRoundCostMicros(
      p.route,
      s.estimatedPromptChars,
      s.text.length - s.roundStartChars,
    );
  }
  const upstream = error instanceof LlmUpstreamError ? error : null;
  s.errorCode =
    error instanceof CodexAuthError
      ? "oauth_unavailable"
      : error instanceof ResponseEofError
        ? "upstream_eof"
        : classifyError(error).code;
  s.errorDetail = upstream !== null ? `HTTP ${upstream.status}` : null;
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
  s.finalStatus = s.text.trim() !== "" ? "incomplete" : "error";
}
