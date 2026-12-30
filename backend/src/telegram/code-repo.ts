import type { TrackedD1 } from "../db";

const encoder = new TextEncoder();

export const LOGIN_CODE_TTL_MS = 5 * 60_000;
/** How long after expiry a number cannot be issued again: the old message with it is still in a chat. */
export const LOGIN_CODE_RESERVE_MS = 24 * 3_600_000;
export const CODE_ISSUE_WINDOW_MS = 5 * 60_000;
export const CODE_ISSUE_LIMIT = 5;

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

export type StartCommand = {
  updateId: number;
  messageId: number;
  telegramId: number;
  telegramName: string;
};

/**
Tells whether the command needs no answer any more (a repeated delivery, or an older command than the
one behind the current code), and how many codes the account got in the current window.
*/
export async function readStartState(
  db: TrackedD1,
  command: StartCommand,
  nowMs: number,
): Promise<{ isHandled: boolean; issuedCount: number }> {
  const row = await db.first<{ is_handled: number; issued_count: number }>(
    db
      .prepare(
        `SELECT
           EXISTS (SELECT 1 FROM telegram_webhook_updates WHERE update_id = ?1)
           OR EXISTS (
             SELECT 1 FROM telegram_login_codes
             WHERE telegram_id = ?2 AND message_id > ?3 AND expires_at > ?4
           ) AS is_handled,
           COALESCE((
             SELECT count FROM telegram_code_issue_limits WHERE telegram_id = ?2 AND expires_at > ?4
           ), 0) AS issued_count`,
      )
      .bind(command.updateId, command.telegramId, command.messageId, nowMs),
  );
  return { isHandled: row?.is_handled === 1, issuedCount: row?.issued_count ?? 0 };
}

/** Marks the command as handled and counts it. The plain INSERT aborts a concurrent repeated delivery. */
function claimStartStatements(
  db: TrackedD1,
  command: StartCommand,
  nowMs: number,
): D1PreparedStatement[] {
  return [
    db
      .prepare(
        "INSERT INTO telegram_webhook_updates (update_id, created_at, expires_at) VALUES (?, ?, ?)",
      )
      .bind(command.updateId, nowMs, nowMs + WEBHOOK_UPDATE_TTL_MS),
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
           END`,
      )
      .bind(command.telegramId, nowMs, nowMs + CODE_ISSUE_WINDOW_MS),
  ];
}

/** Handles a command over the limit without issuing a code. */
export async function claimRefusedStart(
  db: TrackedD1,
  command: StartCommand,
  nowMs: number,
): Promise<void> {
  await db.batch(claimStartStatements(db, command, nowMs));
}

async function findFreeCode(
  db: TrackedD1,
  secret: string,
  { nowMs, generateCode }: { nowMs: number; generateCode: () => string },
): Promise<{ code: string; codeHash: string }> {
  for (let attempt = 0; attempt < MAX_COLLISION_RETRIES; attempt += 1) {
    const code = generateCode();
    const codeHash = await hashLoginCode(secret, code);
    const taken = await db.first(
      db
        .prepare("SELECT 1 FROM telegram_login_codes WHERE code_hash = ? AND expires_at > ?")
        .bind(codeHash, nowMs - LOGIN_CODE_RESERVE_MS),
    );
    if (taken === null) {
      return { code, codeHash };
    }
  }
  throw new Error("No free Telegram login code");
}

/**
Handles the command and replaces the account's code in one transaction. When it fails, or loses a race
for the number, the update or the account, nothing is stored and Telegram's redelivery starts over.
*/
export async function issueLoginCode(
  db: TrackedD1,
  secret: string,
  {
    command,
    nowMs,
    generateCode = generateLoginCode,
  }: { command: StartCommand; nowMs: number; generateCode?: () => string },
): Promise<{ code: string; codeHash: string }> {
  const issued = await findFreeCode(db, secret, { nowMs, generateCode });
  await db.batch([
    ...claimStartStatements(db, command, nowMs),
    // A newer command keeps its active code, and the unique index then aborts this transaction.
    db
      .prepare(
        `UPDATE telegram_login_codes SET is_active = 0
         WHERE telegram_id = ? AND is_active = 1 AND (message_id < ? OR expires_at <= ?)`,
      )
      .bind(command.telegramId, command.messageId, nowMs),
    db
      .prepare("DELETE FROM telegram_login_codes WHERE code_hash = ? AND expires_at <= ?")
      .bind(issued.codeHash, nowMs - LOGIN_CODE_RESERVE_MS),
    db
      .prepare(
        `INSERT INTO telegram_login_codes
           (code_hash, telegram_id, telegram_name, message_id, created_at, expires_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        issued.codeHash,
        command.telegramId,
        command.telegramName,
        command.messageId,
        nowMs,
        nowMs + LOGIN_CODE_TTL_MS,
      ),
  ]);
  return issued;
}

/**
Cancels a code whose message failed and leaves the command to redelivery. The message may have arrived
anyway: once its code is used or replaced, the command counts as handled.
*/
export async function releaseUnsentStart(
  db: TrackedD1,
  { updateId, telegramId }: StartCommand,
  codeHash: string,
): Promise<void> {
  const whileActive =
    "EXISTS (SELECT 1 FROM telegram_login_codes WHERE code_hash = ? AND is_active = 1)";
  await db.batch([
    db
      .prepare(`DELETE FROM telegram_webhook_updates WHERE update_id = ? AND ${whileActive}`)
      .bind(updateId, codeHash),
    db
      .prepare(
        `UPDATE telegram_code_issue_limits SET count = MAX(0, count - 1)
         WHERE telegram_id = ? AND ${whileActive}`,
      )
      .bind(telegramId, codeHash),
    deactivateCodeStatement(db, codeHash),
  ]);
}

function deactivateCodeStatement(db: TrackedD1, codeHash: string): D1PreparedStatement {
  return db
    .prepare("UPDATE telegram_login_codes SET is_active = 0 WHERE code_hash = ? AND is_active = 1")
    .bind(codeHash);
}

export async function cancelLoginCode(db: TrackedD1, codeHash: string): Promise<void> {
  await db.run(deactivateCodeStatement(db, codeHash));
}

export async function findLoginCodeAccount(
  db: TrackedD1,
  { codeHash, nowMs }: { codeHash: string; nowMs: number },
): Promise<null | { telegramId: number; telegramName: string }> {
  const row = await db.first<{ telegram_id: number; telegram_name: string }>(
    db
      .prepare(
        `SELECT telegram_id, telegram_name FROM telegram_login_codes
         WHERE code_hash = ? AND is_active = 1 AND expires_at > ?`,
      )
      .bind(codeHash, nowMs),
  );
  return row === null ? null : { telegramId: row.telegram_id, telegramName: row.telegram_name };
}

/** Uses up the code in one statement: two parallel requests with the same code cannot both win. */
export async function didConsumeLoginCode(
  db: TrackedD1,
  { codeHash, nowMs }: { codeHash: string; nowMs: number },
): Promise<boolean> {
  const res = await db.run(
    db
      .prepare(
        `UPDATE telegram_login_codes SET is_active = 0
         WHERE code_hash = ? AND is_active = 1 AND expires_at > ?`,
      )
      .bind(codeHash, nowMs),
  );
  return res.meta.changes > 0;
}

/** Daily cleanup of expired login codes, webhook dedup records, and rate-limit windows. */
export async function purgeExpiredTelegramLoginRows(db: TrackedD1, nowMs: number): Promise<void> {
  await db.batch([
    db
      .prepare("DELETE FROM telegram_login_codes WHERE expires_at <= ?")
      .bind(nowMs - LOGIN_CODE_RESERVE_MS),
    db.prepare("DELETE FROM telegram_webhook_updates WHERE expires_at <= ?").bind(nowMs),
    db.prepare("DELETE FROM telegram_code_issue_limits WHERE expires_at <= ?").bind(nowMs),
    db.prepare("DELETE FROM telegram_code_rate_limits WHERE expires_at <= ?").bind(nowMs),
  ]);
}
