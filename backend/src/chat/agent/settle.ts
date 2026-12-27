import type { TrackedD1 } from "../../db";
import type { FinalizeRunInput } from "../../quotas/types";
import type { AgentLoopParams, TurnState } from "./state";

import { logEvent } from "../../logger";
import { didFinalizeRunAtomically } from "../../quotas/finalize";
import { readRunStateOf, type RunState } from "../../quotas/usage-repo";
import { encodeEnvelope, type PreparedTurnContext } from "../history";
import { runErrorMessage } from "../run-error";

/**
Fixes the final status when the run was interrupted: a stop by the student wins, then a timeout
or a lost client. The turn is over, so a step still running has failed.
*/
export function applyInterruption(
  p: AgentLoopParams,
  s: TurnState,
  interruption: { timedOut: boolean },
): void {
  if (p.isStoppedByUser()) {
    Object.assign(s, {
      finalStatus: "stopped",
      metadata: undefined,
      errorCode: "user_stopped",
      errorDetail: null,
    });
  } else if (interruption.timedOut || p.signal.aborted) {
    Object.assign(s, {
      finalStatus: "incomplete",
      metadata: undefined,
      errorCode: interruption.timedOut ? "run_timeout" : "upstream_incomplete",
      // An upstream status seen before the interruption does not explain it.
      errorDetail: null,
    });
  }
  for (const step of s.steps) {
    if (step.state === "running") {
      step.state = "error";
    }
  }
  if (s.finalStatus !== "done") {
    Object.assign(s, { metadata: undefined });
  }
}

/** The answer is paid for and lives only in memory, so a storage failure gets two more tries. */
const FINALIZE_RETRY_DELAYS_MS = [250, 1000];

/**
Saves the finished run; true when its state is the one stored. Only the storage write is repeated, never a model
request. The write is atomic and guarded by the running status, so a repeat cannot charge twice. After a failure with
an unknown outcome the row may no longer be running because the first try did go through.
*/
async function didSaveRun(db: TrackedD1, input: FinalizeRunInput): Promise<boolean> {
  for (const delay of FINALIZE_RETRY_DELAYS_MS) {
    try {
      return await didFinalizeRunAtomically(db, input);
    } catch (error) {
      logEvent("warn", "chat_run_save_retry", { runId: input.runId, error: String(error) });
      await new Promise((resolve) => {
        setTimeout(resolve, delay);
      });
    }
    const state = await stateAfterFailure(db, input.runId);
    if (state !== null && state.status !== "running") {
      // Another finalizer of the same status, the sweeper of expired runs say, stored another message.
      return state.status === input.finalStatus && state.errorCode === (input.errorCode ?? null);
    }
  }
  return await didFinalizeRunAtomically(db, input);
}

async function stateAfterFailure(db: TrackedD1, runId: string): Promise<null | RunState> {
  try {
    return await readRunStateOf(db, runId);
  } catch {
    // The next try tells.
    return null;
  }
}

/** Writes the terminal state once and sends the closing frame (or `run_expired` when another finalizer won). */
export async function settleRun(
  p: AgentLoopParams,
  s: TurnState,
  prepared: PreparedTurnContext | undefined,
): Promise<void> {
  const { finalStatus, text, steps } = s;
  const errorMessage =
    finalStatus === "done" || finalStatus === "stopped"
      ? null
      : runErrorMessage(s.errorCode, Boolean(text.trim()), s.errorDetail);
  const hasWon = await didSaveRun(p.db, {
    runId: p.runId,
    finalStatus,
    messageStatus: finalStatus,
    contentTex: text,
    stepsJson: JSON.stringify(steps),
    agentItemsJson: encodeEnvelope({
      version: 1,
      complete: finalStatus === "done",
      provenance: prepared?.provenance ?? null,
      items: s.newItems,
    }),
    metadata: s.metadata,
    errorCode: s.errorCode,
    errorMessage,
    actualCostMicros: s.cost,
    isCostUncertain: s.uncertain,
    uncertaintyEstimated: true,
    estimatedPromptChars: s.estimatedPromptChars,
    streamedOutputChars: text.length,
    inputTokens: s.inputTokens,
    cachedTokens: s.cachedTokens,
    cacheWriteTokens: s.cacheWriteTokens,
    outputTokens: s.outputTokens,
    toolRounds: s.rounds,
    toolCalls: s.toolCalls,
  });
  if (!hasWon) {
    p.sendFrame({
      type: "error",
      code: "run_expired",
      message: "Ответ уже завершен. Обнови историю беседы.",
    });
    return;
  }
  p.sendFrame({
    type: "done",
    runId: p.runId,
    status: finalStatus,
    errorMessage,
    text,
    steps,
    degraded: p.degraded,
    block: null,
    suggestion: s.metadata?.suggestion ?? null,
    contextLimited: p.contextLimited ?? false,
  });
}
