import type { Env } from "../../src/types";

import { fakeRateLimits } from "./rate-limit";

export function makeTestEnv(db: D1Database): Env {
  return {
    DB: db,
    HOMEWORK_SYNC: {} as Env["HOMEWORK_SYNC"],
    GRADES_SYNC: {} as Env["GRADES_SYNC"],
    CHAT_RUNNER: {} as Env["CHAT_RUNNER"],
    ALLOWED_ORIGINS: "https://hse.nalinor.dev,http://localhost:5173",
    TURNSTILE_EXPECTED_HOSTNAMES: "hse.nalinor.dev,localhost",
    TELEGRAM_JWKS_URL: "https://oauth.telegram.org/.well-known/jwks.json",
    TELEGRAM_ISSUER: "https://oauth.telegram.org",
    TELEGRAM_WEBHOOK_URL: "https://hse-api.nalinor.dev/v1/telegram/webhook",
    ALLOWANCE_JWT_SECRET: "test_allowance_secret_32_bytes_minimum_ok",
    BROWSER_TOKEN_SECRET: "test_browser_secret_32_bytes_minimum_ok",
    TURNSTILE_SECRET_KEY: "test_turnstile_secret",
    TELEGRAM_BOT_TOKEN: "123456:test_bot_token",
    TELEGRAM_CLIENT_ID: "123456",
    OPENAI_API_KEY: "test_openai_key",
    OWNER_TELEGRAM_ID: "999001",
    ...fakeRateLimits(),
  };
}
