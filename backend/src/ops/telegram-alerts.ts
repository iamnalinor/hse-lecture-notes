import type { TrackedD1 } from "../db";
import type { Env, FetchLike } from "../types";

import { logEvent } from "../logger";
import { claimAlertLease, markAlertSent } from "../service-config-repo";
import { sendTelegramMessage } from "../telegram/bot-api";
import { isNonEmpty } from "../text";

export type AlertKey =
  | "lastFrontendDispatchErrorAt"
  | "lastFrontendMismatchAt"
  | "lastFrontendStuckAt"
  | "lastFrontendUnknownAt"
  | "lastFrontendUnverifiedAt"
  | "lastGradeSourceErrorAt"
  | "lastGuestExceededAt"
  | "lastHomeworkSourceErrorAt"
  | "lastWeeklyExceededAt"
  | "lastWeeklyWarnAt";

const DELIVERY_LEASE_MS = 60_000;
const ALERT_COOLDOWN_MS = 6 * 60 * 60 * 1000; // 6 hours

type AlertEnv = Pick<Env, "OWNER_TELEGRAM_ID" | "TELEGRAM_BOT_TOKEN">;
type Alert = AlertKey | { key: AlertKey; lastSuccessMs: number; failureMs: number };

// Workflow incidents stay muted until a successful run. Other alerts use a fixed cooldown.
function deliveryWindow(alert: Alert, nowMs: number) {
  return typeof alert === "string"
    ? { key: alert, cutoff: nowMs - ALERT_COOLDOWN_MS, marker: nowMs }
    : { key: alert.key, cutoff: alert.lastSuccessMs, marker: alert.failureMs };
}

export async function didSendOwnerAlert(
  env: AlertEnv,
  db: TrackedD1,
  alert: Alert,
  message: string,
  nowMs = Date.now(),
  fetchImpl: FetchLike = fetch,
): Promise<boolean> {
  if (!isNonEmpty(env.TELEGRAM_BOT_TOKEN) || !isNonEmpty(env.OWNER_TELEGRAM_ID)) {
    return false;
  }

  const { key, cutoff, marker } = deliveryWindow(alert, nowMs);
  const sentPath = `$.${key}`;
  const leasePath = `$.${key}Lease`;
  const leaseUntil = nowMs + DELIVERY_LEASE_MS;
  const claim = await claimAlertLease(db, {
    leaseKey: `${key}Lease`,
    leasePath,
    leaseUntil,
    sentPath,
    // A reported mismatch mutes less certain reasons until recovery. They never mute a mismatch.
    suppressPath:
      key === "lastFrontendUnknownAt" || key === "lastFrontendUnverifiedAt"
        ? "$.lastFrontendMismatchAt"
        : null,
    cutoff,
    nowMs,
  });
  if (claim.meta.changes !== 1) {
    return false;
  }
  const wasDelivered = await hasDelivered(env, { alert, message, fetchImpl });
  if (wasDelivered) {
    await markAlertSent(db, { leasePath, leaseUntil, sentPath, marker, nowMs });
  }
  return wasDelivered;
}

async function hasDelivered(
  env: AlertEnv,
  { alert, message, fetchImpl }: { alert: Alert; message: string; fetchImpl: FetchLike },
): Promise<boolean> {
  const response = await sendTelegramMessage(
    env.TELEGRAM_BOT_TOKEN ?? "",
    {
      chat_id: env.OWNER_TELEGRAM_ID ?? "",
      text: `[hse-lecture-notes-api] ${message}`,
      disable_web_page_preview: true,
    },
    fetchImpl,
  );
  if (typeof alert !== "string" && !response.ok) {
    logEvent("error", "workflow_alert", {
      key: alert.key,
      status: response.status,
      message: "Telegram delivery failed",
    });
  }
  return response.ok;
}
