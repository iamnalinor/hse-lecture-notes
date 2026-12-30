import type { TrackedD1 } from "../db";

export const GUESS_WINDOW_MS = 5 * 60_000;
export const GUESS_LIMIT_BROWSER = 5;
export const GUESS_LIMIT_NETWORK = 30;
export const GUESS_LIMIT_GLOBAL = 200;

export type GuessSlot = { scopeKey: string; windowStart: number };
export type GuessLimitResult =
  { allowed: false; retryAfterSec: number } | { allowed: true; slot: GuessSlot };

/** Atomically reserves one attempt in a 5-minute window, or reports the remaining seconds. */
export async function tryConsumeGuessSlot(
  db: TrackedD1,
  { scopeKey, limit, nowMs }: { scopeKey: string; limit: number; nowMs: number },
): Promise<GuessLimitResult> {
  const row = await db.first<{ window_start: number }>(
    db
      .prepare(
        `INSERT INTO telegram_code_rate_limits (scope_key, window_start, count, expires_at)
         VALUES (?1, ?2, 1, ?3)
         ON CONFLICT(scope_key) DO UPDATE SET
           window_start = CASE
             WHEN telegram_code_rate_limits.expires_at <= excluded.window_start THEN excluded.window_start
             ELSE telegram_code_rate_limits.window_start
           END,
           count = CASE
             WHEN telegram_code_rate_limits.expires_at <= excluded.window_start THEN 1
             ELSE telegram_code_rate_limits.count + 1
           END,
           expires_at = CASE
             WHEN telegram_code_rate_limits.expires_at <= excluded.window_start THEN excluded.expires_at
             ELSE telegram_code_rate_limits.expires_at
           END
         WHERE telegram_code_rate_limits.expires_at <= excluded.window_start
            OR telegram_code_rate_limits.count < ?4
         RETURNING window_start`,
      )
      .bind(scopeKey, nowMs, nowMs + GUESS_WINDOW_MS, limit),
  );
  if (row !== null) {
    return { allowed: true, slot: { scopeKey, windowStart: row.window_start } };
  }
  const existing = await db.first<{ expires_at: number }>(
    db
      .prepare("SELECT expires_at FROM telegram_code_rate_limits WHERE scope_key = ?")
      .bind(scopeKey),
  );
  const remainingMs = (existing?.expires_at ?? nowMs + GUESS_WINDOW_MS) - nowMs;
  return { allowed: false, retryAfterSec: Math.max(1, Math.ceil(remainingMs / 1000)) };
}

/** Releases reserved guess slots (e.g. shared network/global limits after a valid login). */
export async function refundGuessSlots(db: TrackedD1, slots: readonly GuessSlot[]): Promise<void> {
  if (slots.length === 0) {
    return;
  }
  await db.batch(
    slots.map((slot) =>
      db
        .prepare(
          `UPDATE telegram_code_rate_limits
           SET count = MAX(0, count - 1)
           WHERE scope_key = ? AND window_start = ?`,
        )
        .bind(slot.scopeKey, slot.windowStart),
    ),
  );
}
