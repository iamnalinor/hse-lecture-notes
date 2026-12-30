import type { TrackedD1 } from "../db";

const encoder = new TextEncoder();

export const LOGIN_CODE_TTL_MS = 5 * 60_000;
/** How long after expiry a number cannot be issued again: the old message with it is still in a chat. */
export const LOGIN_CODE_RESERVE_MS = 24 * 3_600_000;
export const CODE_ISSUE_WINDOW_MS = 5 * 60_000;
export const CODE_ISSUE_LIMIT = 5;

/** Longer than one delivery can take. Afterwards a redelivery may handle a command left unfinished. */
export const START_CLAIM_MS = 60_000;
/** Telegram redelivers updates for up to a day. */
const ACCOUNT_RETENTION_MS = 48 * 3_600_000;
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
  messageId: number;
  telegramId: number;
  telegramName: string;
};

/**
`issued`: the code is stored and has to be sent. `refused`: the command is over the limit, and only the
first such command gets a warning. `handled`: a repeated or outdated command. `busy`: another delivery
of this command is still running.
*/
export type StartResult =
  | { kind: "busy" }
  | { kind: "handled" }
  | { kind: "issued"; code: string; claim: StartClaim }
  | { kind: "refused"; claim: StartClaim; shouldWarn: boolean };

/**
One delivery's hold on a command. A refused command reserves no number, so another account may hold
the same hash: every change names the account too.
*/
export type StartClaim = { codeHash: string; telegramId: number };

/**
Takes the command over unless a newer one came or it is already handled. Message ids grow within a
private chat, so they give the order.
A failed send (`retry_at = 0`) has cancelled its code, so another attempt is not counted again. A delivery
that stopped halfway may have sent its code: a new code counts, and once the first is used, none is issued.
*/
function claimStartStatement(
  db: TrackedD1,
  command: StartCommand,
  { codeHash, nowMs }: { codeHash: string; nowMs: number },
): D1PreparedStatement {
  return db
    .prepare(
      `INSERT INTO telegram_code_accounts AS account
         (telegram_id, last_message_id, claim_code_hash, retry_at, count, window_expires_at)
       VALUES (?1, ?2, ?3, ?4, 1, ?5)
       ON CONFLICT(telegram_id) DO UPDATE SET
         last_message_id = excluded.last_message_id,
         claim_code_hash = excluded.claim_code_hash,
         retry_at = excluded.retry_at,
         count = CASE
           WHEN account.window_expires_at <= ?6 THEN 1
           WHEN account.last_message_id = excluded.last_message_id
             AND (account.retry_at = 0 OR account.count > ${CODE_ISSUE_LIMIT}) THEN account.count
           ELSE account.count + 1
         END,
         window_expires_at = CASE
           WHEN account.window_expires_at <= ?6 THEN excluded.window_expires_at
           ELSE account.window_expires_at
         END
       WHERE account.last_message_id < excluded.last_message_id
         OR (
           account.last_message_id = excluded.last_message_id
           AND account.retry_at <= ?6
           AND (account.retry_at = 0 OR NOT EXISTS (
             SELECT 1 FROM telegram_login_codes AS sent
             WHERE sent.code_hash = account.claim_code_hash
               AND sent.telegram_id = account.telegram_id
               AND sent.is_active = 0
           ))
         )`,
    )
    .bind(
      command.telegramId,
      command.messageId,
      codeHash,
      nowMs + START_CLAIM_MS,
      nowMs + CODE_ISSUE_WINDOW_MS,
      nowMs,
    );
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
Decides on the command and stores its code in one transaction, so concurrent commands cannot exceed the
limit. When it fails, nothing is stored and Telegram's redelivery starts over. A refused command leaves
the last issued code working: the account gets no other one until the window ends.
*/
export async function issueLoginCode(
  db: TrackedD1,
  secret: string,
  {
    command,
    nowMs,
    generateCode = generateLoginCode,
  }: { command: StartCommand; nowMs: number; generateCode?: () => string },
): Promise<StartResult> {
  const { code, codeHash } = await findFreeCode(db, secret, { nowMs, generateCode });
  const issuingCondition = `EXISTS (
    SELECT 1 FROM telegram_code_accounts
    WHERE telegram_id = ?1 AND claim_code_hash = ?2 AND count <= ${CODE_ISSUE_LIMIT}
  )`;
  const results = await db.batch<{
    is_claimed: number;
    is_busy: null | number;
    count: number;
  }>([
    claimStartStatement(db, command, { codeHash, nowMs }),
    db
      .prepare(
        `UPDATE telegram_login_codes SET is_active = 0
         WHERE telegram_id = ?1 AND is_active = 1 AND ${issuingCondition}`,
      )
      .bind(command.telegramId, codeHash),
    db
      .prepare("DELETE FROM telegram_login_codes WHERE code_hash = ? AND expires_at <= ?")
      .bind(codeHash, nowMs - LOGIN_CODE_RESERVE_MS),
    db
      .prepare(
        `INSERT INTO telegram_login_codes
           (code_hash, telegram_id, telegram_name, created_at, expires_at)
         SELECT ?2, ?1, ?3, ?4, ?5 WHERE ${issuingCondition}`,
      )
      .bind(command.telegramId, codeHash, command.telegramName, nowMs, nowMs + LOGIN_CODE_TTL_MS),
    db
      .prepare(
        `SELECT claim_code_hash = ?2 AS is_claimed, count,
           last_message_id = ?3 AND retry_at > ?4 AS is_busy
         FROM telegram_code_accounts WHERE telegram_id = ?1`,
      )
      .bind(command.telegramId, codeHash, command.messageId, nowMs),
  ]);
  const state = results.at(-1)?.results[0];
  if (state === undefined) {
    throw new Error("Telegram login command was not stored");
  }
  if (state.is_claimed !== 1) {
    return { kind: state.is_busy === 1 ? "busy" : "handled" };
  }
  const claim = { codeHash, telegramId: command.telegramId };
  return state.count <= CODE_ISSUE_LIMIT
    ? { kind: "issued", code, claim }
    : { kind: "refused", claim, shouldWarn: state.count === CODE_ISSUE_LIMIT + 1 };
}

function finishStartStatement(db: TrackedD1, claim: StartClaim): D1PreparedStatement {
  return db
    .prepare(
      `UPDATE telegram_code_accounts SET retry_at = NULL
       WHERE telegram_id = ? AND claim_code_hash = ?`,
    )
    .bind(claim.telegramId, claim.codeHash);
}

/** Marks the command as answered: its redelivery gets no second message. */
export async function finishStart(db: TrackedD1, claim: StartClaim): Promise<void> {
  await db.run(finishStartStatement(db, claim));
}

/** Cancels a code that cannot be delivered and finishes its command. */
export async function cancelUndeliverableStart(db: TrackedD1, claim: StartClaim): Promise<void> {
  await db.batch([deactivateCodeStatement(db, claim.codeHash), finishStartStatement(db, claim)]);
}

/**
Cancels a code whose message failed and lets redelivery handle the command at once. The message may
have arrived anyway: once its code is used, the command is finished.
*/
export async function releaseUnsentStart(db: TrackedD1, claim: StartClaim): Promise<void> {
  await db.batch([
    db
      .prepare(
        `UPDATE telegram_code_accounts SET retry_at = CASE
           WHEN EXISTS (
             SELECT 1 FROM telegram_login_codes WHERE code_hash = ?1 AND is_active = 1
           ) THEN 0
         END
         WHERE telegram_id = ?2 AND claim_code_hash = ?1`,
      )
      .bind(claim.codeHash, claim.telegramId),
    deactivateCodeStatement(db, claim.codeHash),
  ]);
}

/** Lets redelivery repeat a warning that failed to send. */
export async function releaseUnsentWarning(db: TrackedD1, claim: StartClaim): Promise<void> {
  await db.run(
    db
      .prepare(
        `UPDATE telegram_code_accounts SET retry_at = 0
         WHERE telegram_id = ? AND claim_code_hash = ?`,
      )
      .bind(claim.telegramId, claim.codeHash),
  );
}

function deactivateCodeStatement(db: TrackedD1, codeHash: string): D1PreparedStatement {
  return db
    .prepare("UPDATE telegram_login_codes SET is_active = 0 WHERE code_hash = ? AND is_active = 1")
    .bind(codeHash);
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

/** Daily cleanup of expired login codes, finished commands, and rate-limit windows. */
export async function purgeExpiredTelegramLoginRows(db: TrackedD1, nowMs: number): Promise<void> {
  await db.batch([
    db
      .prepare("DELETE FROM telegram_login_codes WHERE expires_at <= ?")
      .bind(nowMs - LOGIN_CODE_RESERVE_MS),
    db
      .prepare("DELETE FROM telegram_code_accounts WHERE window_expires_at <= ?")
      .bind(nowMs - ACCOUNT_RETENTION_MS),
    db.prepare("DELETE FROM telegram_code_rate_limits WHERE expires_at <= ?").bind(nowMs),
  ]);
}
