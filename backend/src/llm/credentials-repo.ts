import type { TrackedD1 } from "../db";

/** SQL of `codex_credentials`: the single row with the encrypted OAuth pair and its refresh lease. */

export type CodexCredentialsRow = {
  id: number;
  version: number;
  encrypted_payload: string;
  status: string;
  lease_owner: null | string;
  lease_until: number;
  updated_at: number;
};

export async function readCredentialsRow(db: TrackedD1): Promise<CodexCredentialsRow | null> {
  return await db.first<CodexCredentialsRow>(
    db.prepare("SELECT * FROM codex_credentials WHERE id = 1"),
  );
}

/** Takes the refresh lease of this credential version, unless someone else holds it. */
export async function acquireRefreshLease(
  db: TrackedD1,
  lease: { owner: string; until: number; version: number; nowMs: number },
): Promise<D1Result> {
  return await db.run(
    db
      .prepare(
        `UPDATE codex_credentials
         SET lease_owner = ?, lease_until = ?, updated_at = ?
         WHERE id = 1
           AND version = ?
           AND status = 'ok'
           AND (lease_until < ? OR lease_owner IS NULL)`,
      )
      .bind(lease.owner, lease.until, lease.nowMs, lease.version, lease.nowMs),
  );
}

/** Only the holder of a live lease may declare the refresh token dead. */
export async function markNeedsReauth(
  db: TrackedD1,
  lease: { owner: string; version: number; updatedAt: number; aliveAt: number },
): Promise<D1Result> {
  return await db.run(
    db
      .prepare(
        `UPDATE codex_credentials
               SET status = 'needs_reauth', lease_owner = NULL, lease_until = 0, updated_at = ?
               WHERE id = 1 AND lease_owner = ? AND version = ? AND lease_until > ?`,
      )
      .bind(lease.updatedAt, lease.owner, lease.version, lease.aliveAt),
  );
}

/** Saves a rotated pair over the version it was refreshed from. */
export async function saveRotatedCredentials(
  db: TrackedD1,
  saved: { encryptedPayload: string; version: number; nowMs: number },
): Promise<D1Result> {
  return await db.run(
    db
      .prepare(
        `UPDATE codex_credentials
           SET version = version + 1,
               encrypted_payload = ?,
               status = 'ok',
               lease_owner = NULL,
               lease_until = 0,
               updated_at = ?
           WHERE id = 1 AND version = ?`,
      )
      .bind(saved.encryptedPayload, saved.nowMs, saved.version),
  );
}

export async function releaseRefreshLease(
  db: TrackedD1,
  lease: { owner: string; nowMs: number },
): Promise<void> {
  await db.run(
    db
      .prepare(
        `UPDATE codex_credentials
           SET lease_owner = NULL, lease_until = 0, updated_at = ?
           WHERE id = 1 AND lease_owner = ?`,
      )
      .bind(lease.nowMs, lease.owner),
  );
}
