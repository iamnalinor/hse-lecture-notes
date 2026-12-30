-- Migration 0011: Telegram bot code login (one-time codes, webhook dedup, and rate limits)

-- A row outlives its code by a day (LOGIN_CODE_RESERVE_MS): the number is still in the first owner's
-- chat, so handing it to another account would let that owner into the other account.
CREATE TABLE IF NOT EXISTS telegram_login_codes (
  code_hash TEXT PRIMARY KEY,
  telegram_id INTEGER NOT NULL,
  telegram_name TEXT NOT NULL,
  -- The /start command behind the code: a late redelivery of an older command must not replace it.
  message_id INTEGER NOT NULL,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_telegram_login_codes_tg
  ON telegram_login_codes(telegram_id);

CREATE UNIQUE INDEX IF NOT EXISTS idx_telegram_login_codes_active
  ON telegram_login_codes(telegram_id) WHERE is_active = 1;

CREATE INDEX IF NOT EXISTS idx_telegram_login_codes_expires
  ON telegram_login_codes(expires_at);

CREATE TABLE IF NOT EXISTS telegram_webhook_updates (
  update_id INTEGER PRIMARY KEY,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_telegram_webhook_updates_expires
  ON telegram_webhook_updates(expires_at);

CREATE TABLE IF NOT EXISTS telegram_code_issue_limits (
  telegram_id INTEGER PRIMARY KEY,
  window_start INTEGER NOT NULL,
  count INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_telegram_code_issue_limits_expires
  ON telegram_code_issue_limits(expires_at);

CREATE TABLE IF NOT EXISTS telegram_code_rate_limits (
  scope_key TEXT PRIMARY KEY,
  window_start INTEGER NOT NULL,
  count INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_telegram_code_rate_limits_expires
  ON telegram_code_rate_limits(expires_at);
