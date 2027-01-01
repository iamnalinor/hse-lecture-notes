import type { TrackedD1 } from "./db";

/** SQL of `service_config`: one JSON value per key (`policy`, `alerts_state`). */

export async function readPolicyRow(db: TrackedD1): Promise<null | { value_json: string }> {
  return await db.first<{ value_json: string }>(
    db.prepare("SELECT value_json FROM service_config WHERE key = 'policy'"),
  );
}

/**
Takes the delivery lease of one alert inside `alerts_state`, unless it is held or the alert was
sent after `cutoff`. One changed row means the lease is ours.
*/
export async function claimAlertLease(
  db: TrackedD1,
  claim: {
    leaseKey: string;
    leasePath: string;
    leaseUntil: number;
    sentPath: string;
    suppressPath: null | string;
    cutoff: number;
    nowMs: number;
  },
): Promise<D1Result> {
  const { leaseKey, leasePath, leaseUntil, sentPath, cutoff, nowMs } = claim;
  return await db.run(
    db
      .prepare(`
    INSERT INTO service_config (key, value_json, updated_at) VALUES ('alerts_state', json_object(?, ?), ?)
    ON CONFLICT(key) DO UPDATE SET value_json = json_set(value_json, ?, ?), updated_at = excluded.updated_at
    WHERE COALESCE(json_extract(value_json, ?), 0) <= ?
      AND (COALESCE(json_extract(value_json, ?), 0) = 0 OR json_extract(value_json, ?) <= ?)
      AND COALESCE(json_extract(value_json, ?), ?) <= ?
  `)
      .bind(
        leaseKey,
        leaseUntil,
        nowMs,
        leasePath,
        leaseUntil,
        leasePath,
        nowMs,
        sentPath,
        sentPath,
        cutoff,
        claim.suppressPath,
        cutoff,
        cutoff,
      ),
  );
}

/** Records the delivery and drops the lease, if the lease is still the one taken above. */
export async function markAlertSent(
  db: TrackedD1,
  sent: { leasePath: string; leaseUntil: number; sentPath: string; marker: number; nowMs: number },
): Promise<D1Result> {
  return await db.run(
    db
      .prepare(`UPDATE service_config SET value_json = json_set(json_remove(value_json, ?), ?, ?), updated_at = ?
      WHERE key = 'alerts_state' AND json_extract(value_json, ?) = ?`)
      .bind(
        sent.leasePath,
        sent.sentPath,
        sent.marker,
        sent.nowMs,
        sent.leasePath,
        sent.leaseUntil,
      ),
  );
}
