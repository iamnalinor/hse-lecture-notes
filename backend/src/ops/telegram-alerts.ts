import type { TrackedD1 } from "../db";
import type { Env, FetchLike } from "../types";

import { logEvent } from "../logger";

export type AlertKey =
  | "lastFrontendDispatchErrorAt"
  | "lastFrontendFailureAt"
  | "lastGuestExceededAt"
  | "lastOauthErrorAt"
  | "lastVendorFailureAt"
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

export async function sendOwnerAlert(
  env: AlertEnv,
  db: TrackedD1,
  alert: Alert,
  message: string,
  nowMs = Date.now(),
  fetchImpl: FetchLike = fetch,
): Promise<boolean> {
  if (!env.TELEGRAM_BOT_TOKEN || !env.OWNER_TELEGRAM_ID) return false;

  const { key, cutoff, marker } = deliveryWindow(alert, nowMs);
  const sentPath = `$.${key}`;
  const leasePath = `$.${key}Lease`;
  const claim = await db.run(
    db
      .prepare(`
    INSERT INTO service_config (key, value_json, updated_at) VALUES ('alerts_state', json_object(?, ?), ?)
    ON CONFLICT(key) DO UPDATE SET value_json = json_set(value_json, ?, ?), updated_at = excluded.updated_at
    WHERE COALESCE(json_extract(value_json, ?), 0) <= ?
      AND (COALESCE(json_extract(value_json, ?), 0) = 0 OR json_extract(value_json, ?) <= ?)
  `)
      .bind(
        key + "Lease",
        nowMs + DELIVERY_LEASE_MS,
        nowMs,
        leasePath,
        nowMs + DELIVERY_LEASE_MS,
        leasePath,
        nowMs,
        sentPath,
        sentPath,
        cutoff,
      ),
  );
  if (claim.meta.changes !== 1) return false;
  const delivered = await hasDelivered(env, { alert, message, fetchImpl });
  if (delivered) {
    await db.run(
      db
        .prepare(`UPDATE service_config SET value_json = json_set(json_remove(value_json, ?), ?, ?), updated_at = ?
      WHERE key = 'alerts_state' AND json_extract(value_json, ?) = ?`)
        .bind(leasePath, sentPath, marker, nowMs, leasePath, nowMs + DELIVERY_LEASE_MS),
    );
  }
  return delivered;
}

async function hasDelivered(
  env: AlertEnv,
  { alert, message, fetchImpl }: { alert: Alert; message: string; fetchImpl: FetchLike },
): Promise<boolean> {
  let isDelivered: boolean;
  let status: number | undefined;
  try {
    const resp = await fetchImpl(
      `https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/sendMessage`,
      {
        method: "POST",
        signal: AbortSignal.timeout(15_000),
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          chat_id: env.OWNER_TELEGRAM_ID,
          text: `[hse-lecture-notes-api] ${message}`,
          disable_web_page_preview: true,
        }),
      },
    );
    status = resp.status;
    const result = resp.ok ? await resp.json<{ ok?: boolean }>() : undefined;
    isDelivered = result?.ok === true;
  } catch {
    // Network errors may include the bot token in the URL.
    isDelivered = false;
  }
  if (!isDelivered && typeof alert !== "string") {
    logEvent("error", "workflow_alert", {
      key: alert.key,
      status,
      message: "Telegram delivery failed",
    });
  }
  return isDelivered;
}
