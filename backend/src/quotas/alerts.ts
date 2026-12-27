import type { TrackedD1 } from "../db";
import type { ServicePolicy } from "../types";
import type { AdmitRunParams, QuotaEvaluation } from "./types";

import { logEvent } from "../logger";
import { didSendOwnerAlert } from "../ops/telegram-alerts";

/** Tells the owner about budget milestones seen by an admission decision (each alert is rate-limited). */
async function sendAdmissionAlerts(
  env: AdmitRunParams["env"],
  db: TrackedD1,
  policy: ServicePolicy,
  evalRes: QuotaEvaluation,
  nowMs: number,
): Promise<void> {
  // Only the final route determines whether its reservation fits and emits alerts.
  if (evalRes.weeklyWarnTriggered) {
    // The same sum the threshold is compared with: spent, reserved and this question's own reserve.
    const { globalActual7d, globalReserved } = evalRes.budget;
    const projected = globalActual7d + globalReserved + evalRes.reserveMicros;
    const limit = policy.budgets.weeklyGlobalUsdMicros;
    const usd = (micros: number) => `$${(micros / 1_000_000).toFixed(2)}`;
    await didSendOwnerAlert(
      env,
      db,
      "lastWeeklyWarnAt",
      `Weekly budget reaches ~${Math.round((projected / limit) * 100)}% with the current questions (${usd(projected)} of ${usd(limit)}, ${usd(globalActual7d)} already spent).`,
      nowMs,
    );
  }

  if (evalRes.block?.code === "global_budget_exceeded") {
    await didSendOwnerAlert(
      env,
      db,
      "lastWeeklyExceededAt",
      "Global 7-day budget limit exceeded! Chat requests are paused.",
      nowMs,
    );
  } else if (evalRes.block?.code === "guest_budget_exceeded") {
    await didSendOwnerAlert(
      env,
      db,
      "lastGuestExceededAt",
      "Guest 24-hour budget limit exceeded! Guests are prompted to sign in.",
      nowMs,
    );
  }
}

/**
Reports in the background when the caller gives a `defer`: Telegram may take fifteen seconds to fail, and neither the
question nor its refusal should wait for it or fail with it.
*/
export async function reportAdmissionAlerts(
  { defer, env }: Pick<AdmitRunParams, "defer" | "env">,
  db: TrackedD1,
  policy: ServicePolicy,
  evalRes: QuotaEvaluation,
  nowMs: number,
): Promise<void> {
  const report = (async () => {
    try {
      await sendAdmissionAlerts(env, db, policy, evalRes, nowMs);
    } catch (error) {
      logEvent("error", "budget_alert_failed", { error: String(error) });
    }
  })();
  if (defer === undefined) {
    await report;
  } else {
    defer(report);
  }
}
