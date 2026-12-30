import type { TrackedD1 } from "../db";

const encoder = new TextEncoder();

export const LOGIN_CODE_TTL_MS = 5 * 60_000;
export const CODE_ISSUE_WINDOW_MS = 5 * 60_000;
export const CODE_ISSUE_LIMIT = 5;
export const GUESS_WINDOW_MS = 5 * 60_000;
export const GUESS_LIMIT_BROWSER = 5;
export const GUESS_LIMIT_NETWORK = 30;
export const GUESS_LIMIT_GLOBAL = 200;

const WEBHOOK_UPDATE_TTL_MS = 48 * 3_600_000;
const MAX_CODE_VALUE = 1_000_000;
const UNBIASED_UINT32_LIMIT = Math.floor(2 ** 32 / MAX_CODE_VALUE) * MAX_CODE_VALUE;
const MAX_COLLISION_RETRIES = 10;
const CODE_HASH_PREFIX = "hse-lecture-notes:telegram-login-code:v1:";
const BOT_CONFIG_KEY = "telegram_login_bot";
const BOT_USERNAME_RE = /^\w{3,64}$/u;

/** Generates an unbiased 6-digit numeric login code using rejection sampling (leading zeros allowed). */
export function generateLoginCode(): string {
  const buf = new Uint32Array(1);
  for (;;) {
    crypto.getRandomValues(buf);
    const value = buf[0] ?? 0;
    if (value < UNBIASED_UINT32_LIMIT) {
      return String(value % MAX_CODE_VALUE).padStart(6, "0");
    }
  }
}

/** Computes a domain-separated hex HMAC-SHA256 digest of a login code so raw codes are never stored. */
export async function hashLoginCode(secret: string, code: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const digest = await crypto.subtle.sign(
    "HMAC",
    key,
    encoder.encode(`${CODE_HASH_PREFIX}${code}`),
  );
  const bytes = new Uint8Array(digest);
  let hex = "";
  for (const byte of bytes) {
    hex += byte.toString(16).padStart(2, "0");
  }
  return hex;
}

export async function readTelegramLoginBotUsername(db: TrackedD1): Promise<null | string> {
  const row = await db.first<{ value_json: string }>(
    db.prepare("SELECT value_json FROM service_config WHERE key = ?").bind(BOT_CONFIG_KEY),
  );
  if (row === null) {
    return null;
  }
  try {
    const parsed = JSON.parse(row.value_json) as { botUsername?: unknown };
    const name = typeof parsed.botUsername === "string" ? parsed.botUsername.trim() : "";
    return BOT_USERNAME_RE.test(name) ? name : null;
  } catch {
    return null;
  }
}

export async function writeTelegramLoginBot(
  db: TrackedD1,
  info: { botUsername: string; webhookUrl: string; nowMs: number },
): Promise<void> {
  const payload = JSON.stringify({
    botUsername: info.botUsername,
    webhookUrl: info.webhookUrl,
    installedAt: info.nowMs,
  });
  await db.run(
    db
      .prepare(
        `INSERT INTO service_config (key, value_json, updated_at) VALUES (?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`,
      )
      .bind(BOT_CONFIG_KEY, payload, info.nowMs),
  );
}

/** Claims a Telegram `update_id` by equality; returns false when already handled within its TTL. */
export async function didClaimWebhookUpdate(
  db: TrackedD1,
  { updateId, nowMs }: { updateId: number; nowMs: number },
): Promise<boolean> {
  const res = await db.run(
    db
      .prepare(
        `INSERT INTO telegram_webhook_updates (update_id, created_at, expires_at) VALUES (?1, ?2, ?3)
         ON CONFLICT(update_id) DO UPDATE SET
           created_at = excluded.created_at,
           expires_at = excluded.expires_at
         WHERE telegram_webhook_updates.expires_at <= excluded.created_at`,
      )
      .bind(updateId, nowMs, nowMs + WEBHOOK_UPDATE_TTL_MS),
  );
  return res.meta.changes === 1;
}

export async function recordCodeIssueAttempt(
  db: TrackedD1,
  { telegramId, nowMs }: { telegramId: number; nowMs: number },
): Promise<{ count: number; windowStart: number }> {
  const row = await db.first<{ count: number; window_start: number }>(
    db
      .prepare(
        `INSERT INTO telegram_code_issue_limits (telegram_id, window_start, count, expires_at)
         VALUES (?1, ?2, 1, ?3)
         ON CONFLICT(telegram_id) DO UPDATE SET
           window_start = CASE
             WHEN telegram_code_issue_limits.expires_at <= excluded.window_start THEN excluded.window_start
             ELSE telegram_code_issue_limits.window_start
           END,
           count = CASE
             WHEN telegram_code_issue_limits.expires_at <= excluded.window_start THEN 1
             ELSE telegram_code_issue_limits.count + 1
           END,
           expires_at = CASE
             WHEN telegram_code_issue_limits.expires_at <= excluded.window_start THEN excluded.expires_at
             ELSE telegram_code_issue_limits.expires_at
           END
         RETURNING count, window_start`,
      )
      .bind(telegramId, nowMs, nowMs + CODE_ISSUE_WINDOW_MS),
  );
  return { count: row?.count ?? 1, windowStart: row?.window_start ?? nowMs };
}

/** Lets Telegram redeliver an update whose handling failed halfway. */
export async function releaseWebhookUpdate(db: TrackedD1, updateId: number): Promise<void> {
  await db.run(
    db.prepare("DELETE FROM telegram_webhook_updates WHERE update_id = ?").bind(updateId),
  );
}

export async function rollbackUnsentLoginCode(
  db: TrackedD1,
  rollback: { updateId: number; codeHash: string; telegramId: number; windowStart: number },
): Promise<void> {
  await db.batch([
    // A failed send may still have reached the chat, so the number stays reserved until it expires.
    db
      .prepare("UPDATE telegram_login_codes SET is_active = 0 WHERE code_hash = ?")
      .bind(rollback.codeHash),
    db.prepare("DELETE FROM telegram_webhook_updates WHERE update_id = ?").bind(rollback.updateId),
    db
      .prepare(
        `UPDATE telegram_code_issue_limits
         SET count = MAX(0, count - 1)
         WHERE telegram_id = ? AND window_start = ?`,
      )
      .bind(rollback.telegramId, rollback.windowStart),
  ]);
}

/**
Cancels any active code for `telegramId` and stores a fresh unique code hash, regenerating on
collision with any code issued within its lifetime, even a used or cancelled one.
*/
export async function issueUniqueLoginCode(
  db: TrackedD1,
  secret: string,
  input: {
    telegramId: number;
    telegramName: string;
    nowMs: number;
    generateCode?: () => string;
  },
): Promise<null | { code: string; codeHash: string }> {
  const generate = input.generateCode ?? generateLoginCode;
  for (let attempt = 0; attempt < MAX_COLLISION_RETRIES; attempt += 1) {
    const code = generate();
    const codeHash = await hashLoginCode(secret, code);
    const results = await db.batch([
      db
        .prepare("UPDATE telegram_login_codes SET is_active = 0 WHERE telegram_id = ?")
        .bind(input.telegramId),
      db
        .prepare(
          `INSERT INTO telegram_login_codes (code_hash, telegram_id, telegram_name, created_at, expires_at)
           VALUES (?1, ?2, ?3, ?4, ?5)
           ON CONFLICT(code_hash) DO UPDATE SET
             telegram_id = excluded.telegram_id,
             telegram_name = excluded.telegram_name,
             is_active = 1,
             created_at = excluded.created_at,
             expires_at = excluded.expires_at
           WHERE telegram_login_codes.expires_at <= excluded.created_at`,
        )
        .bind(
          codeHash,
          input.telegramId,
          input.telegramName,
          input.nowMs,
          input.nowMs + LOGIN_CODE_TTL_MS,
        ),
    ]);
    if (results[1]?.meta.changes === 1) {
      return { code, codeHash };
    }
  }
  return null;
}

/** Single-statement atomic consumption: two parallel requests for the same code cannot both win. */
export async function consumeLoginCodeAtomic(
  db: TrackedD1,
  { codeHash, nowMs }: { codeHash: string; nowMs: number },
): Promise<null | { telegramId: number; telegramName: string }> {
  const row = await db.first<{ telegram_id: number; telegram_name: string }>(
    db
      .prepare(
        `UPDATE telegram_login_codes SET is_active = 0
         WHERE code_hash = ? AND is_active = 1 AND expires_at > ?
         RETURNING telegram_id, telegram_name`,
      )
      .bind(codeHash, nowMs),
  );
  return row === null ? null : { telegramId: row.telegram_id, telegramName: row.telegram_name };
}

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

/** Daily cleanup of expired login codes, webhook dedup records, and rate-limit windows. */
export async function purgeExpiredTelegramLoginRows(db: TrackedD1, nowMs: number): Promise<void> {
  await db.batch([
    db.prepare("DELETE FROM telegram_login_codes WHERE expires_at <= ?").bind(nowMs),
    db.prepare("DELETE FROM telegram_webhook_updates WHERE expires_at <= ?").bind(nowMs),
    db.prepare("DELETE FROM telegram_code_issue_limits WHERE expires_at <= ?").bind(nowMs),
    db.prepare("DELETE FROM telegram_code_rate_limits WHERE expires_at <= ?").bind(nowMs),
  ]);
}
