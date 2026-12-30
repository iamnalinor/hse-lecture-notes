-- Migration 0011: Telegram bot code login (one-time codes, webhook dedup, and rate limits)

CREATE TABLE IF NOT EXISTS telegram_login_codes (
  code_hash TEXT PRIMARY KEY,
  telegram_id INTEGER NOT NULL,
  telegram_name TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_telegram_login_codes_tg
  ON telegram_login_codes(telegram_id);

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
