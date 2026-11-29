ALTER TABLE usage_runs ADD COLUMN pricing_json TEXT;

CREATE INDEX IF NOT EXISTS idx_usage_runs_browser_time
  ON usage_runs(browser_id, created_at);
CREATE INDEX IF NOT EXISTS idx_usage_runs_tg_time
  ON usage_runs(telegram_id, created_at) WHERE telegram_id IS NOT NULL;
