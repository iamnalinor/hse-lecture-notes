import type { TrackedD1 } from "../db";
import type { ExpiredRun, FinalizeRunInput } from "./types";
import {
  type RunState,
  addActualCostStatement,
  findExpiredRuns,
  findRunningRun,
  markRunFinishedStatement,
  readRunStateOf,
  runningRunMatch,
} from "./usage-repo";

import { finishAssistantMessageStatement, touchThreadOnFinishStatement } from "../chat/thread-repo";
import { estimateUncertainRoundCostMicros, modelPricing, type ModelPricing } from "../pricing";
import { settleRunStatements } from "./budget-repo";

/** The pricing the run was admitted with; older rows name only a catalog version. */
function pricingOf(run: {
  model: string;
  pricing_version: number;
  pricing_json: null | string;
}): ModelPricing {
  return run.pricing_json === null
    ? modelPricing(run.model, run.pricing_version)
    : (JSON.parse(run.pricing_json) as ModelPricing);
}

/**
Transitions a `running` run into its single terminal state.
Guarded by `WHERE id = ? AND status = 'running'` so concurrent stop/done/error/sweep
can NEVER double-charge `budget_hourly` or double-release `budget_reserves`.
*/
export async function didFinalizeRunAtomically(
  db: TrackedD1,
  input: FinalizeRunInput,
): Promise<boolean> {
  const nowMs = input.nowMs ?? Date.now();
  const match = runningRunMatch(input.runId, input.errorCode === "run_expired", nowMs);
  const existing = await findRunningRun(db, match);
  if (existing === null) {
    return false;
  }

  const canBeEmptyError =
    input.finalStatus === "error" &&
    input.errorCode !== "run_expired" &&
    input.actualCostMicros === 0 &&
    (input.toolRounds ?? 0) === 0 &&
    (input.streamedOutputChars ?? input.contentTex?.length ?? 0) === 0;
  const uncertainFloor =
    input.isCostUncertain && input.uncertaintyEstimated !== true
      ? estimateUncertainRoundCostMicros(
          pricingOf(existing),
          input.estimatedPromptChars ?? 6000,
          input.streamedOutputChars ?? input.contentTex?.length ?? 0,
        )
      : 0;

  // Keep the run running until all accounting has been applied in this transaction.
  // A competing finalizer sees no running row; a failure rolls back the entire batch.
  const result = await db.batch([
    addActualCostStatement(db, match, input.actualCostMicros, canBeEmptyError, uncertainFloor),
    finishAssistantMessageStatement(db, match, {
      status: input.messageStatus,
      contentTex: input.contentTex ?? null,
      stepsJson: input.stepsJson ?? null,
      agentItemsJson: input.agentItemsJson ?? null,
      suggestion: input.finalStatus === "done" ? (input.metadata?.suggestion ?? null) : null,
      errorMessage: input.errorMessage ?? null,
      nowMs,
    }),
    touchThreadOnFinishStatement(db, match, nowMs),
    ...settleRunStatements(db, match.condition, match.bindings, nowMs),
    markRunFinishedStatement(db, match, input, nowMs),
  ]);
  return result.at(-1)?.meta.changes === 1;
}

export async function sweepExpiredRuns(db: TrackedD1, nowMs: number): Promise<number> {
  return await finalizeExpiredRuns(db, await findExpiredRuns(db, nowMs), nowMs);
}

export async function finalizeExpiredRuns(
  db: TrackedD1,
  expired: ExpiredRun[],
  nowMs: number,
): Promise<number> {
  let swept = 0;
  for (const row of expired) {
    const isOk = await didFinalizeRunAtomically(db, {
      runId: row.id,
      finalStatus: "error",
      messageStatus: "incomplete",
      errorCode: "run_expired",
      errorMessage:
        "Ответ не завершился вовремя: запуск завис и был снят по таймауту. Код: run_expired.",
      actualCostMicros: row.actual_cost_micros,
      isCostUncertain: true,
      nowMs,
    });
    if (isOk) {
      swept += 1;
    }
  }
  return swept;
}

/** Settle only the polled run, then return the state committed by the winning finalizer. */
export async function readRunAfterExpiry(
  db: TrackedD1,
  run: ExpiredRun,
  nowMs: number,
): Promise<null | RunState> {
  await finalizeExpiredRuns(db, [run], nowMs);
  return await readRunStateOf(db, run.id);
}
