import type { TrackedD1 } from "../db";
import type { Env, FetchLike } from "../types";

import { consumeRateLimit, rateLimitHeaders } from "../rate-limit/limiter";
import { isNonEmpty } from "../text";
import { extractBotIdFromToken, getTelegramMe, setTelegramWebhook } from "./bot-api";
import { writeTelegramLoginBot } from "./code-repo";
import { deriveWebhookSecret } from "./webhook-auth";

const INSTALL_RATE_LIMIT_KEY = "telegram-webhook-install";
const BOT_USERNAME_RE = /^\w{3,64}$/u;

function parseConfiguredWebhookUrl(raw: string | undefined): null | string {
  if (!isNonEmpty(raw?.trim())) {
    return null;
  }
  try {
    const url = new URL(raw.trim());
    return url.protocol === "https:" ? url.href : null;
  } catch {
    return null;
  }
}

function validateInstallConfig(
  env: Env,
):
  | { ok: false; status: number; body: Record<string, unknown> }
  | { ok: true; botToken: string; expectedBotId: number; webhookUrl: string } {
  const botToken = env.TELEGRAM_BOT_TOKEN?.trim();
  if (!isNonEmpty(botToken)) {
    return {
      ok: false,
      status: 503,
      body: { code: "bot_token_missing", message: "TELEGRAM_BOT_TOKEN is not configured" },
    };
  }
  const expectedClientId = env.TELEGRAM_CLIENT_ID.trim();
  const tokenBotId = extractBotIdFromToken(botToken);
  if (tokenBotId === null || tokenBotId !== expectedClientId) {
    return {
      ok: false,
      status: 409,
      body: {
        code: "bot_id_mismatch",
        message: "TELEGRAM_BOT_TOKEN does not belong to TELEGRAM_CLIENT_ID",
      },
    };
  }
  const webhookUrl = parseConfiguredWebhookUrl(env.TELEGRAM_WEBHOOK_URL);
  if (webhookUrl === null) {
    return {
      ok: false,
      status: 503,
      body: { code: "webhook_url_missing", message: "TELEGRAM_WEBHOOK_URL is not configured" },
    };
  }
  return { ok: true, botToken, expectedBotId: Number(expectedClientId), webhookUrl };
}

async function verifyAndRegisterWebhook(
  config: { botToken: string; expectedBotId: number; webhookUrl: string },
  fetchImpl: FetchLike,
): Promise<
  { ok: false; status: number; body: Record<string, unknown> } | { ok: true; botUsername: string }
> {
  const me = await getTelegramMe(config.botToken, fetchImpl);
  const botUsername =
    me.ok && typeof me.result?.username === "string" ? me.result.username.trim() : "";
  if (!me.ok || me.result?.id !== config.expectedBotId || !BOT_USERNAME_RE.test(botUsername)) {
    return {
      ok: false,
      status: 502,
      body: {
        code: "telegram_get_me_failed",
        message: "Telegram getMe did not confirm the configured bot",
      },
    };
  }
  const secretToken = await deriveWebhookSecret(config.botToken);
  const installed = await setTelegramWebhook(
    config.botToken,
    { url: config.webhookUrl, secretToken, allowedUpdates: ["message"] },
    fetchImpl,
  );
  if (!installed.ok || installed.result !== true) {
    return {
      ok: false,
      status: 502,
      body: {
        code: "telegram_set_webhook_failed",
        message: "Telegram setWebhook did not confirm the webhook",
      },
    };
  }
  return { ok: true, botUsername };
}

export async function handleTelegramWebhookInstall(
  env: Env,
  db: TrackedD1,
  options: { nowMs?: number; fetchImpl?: FetchLike } = {},
): Promise<{ status: number; body: Record<string, unknown>; headers?: Headers }> {
  const verdict = await consumeRateLimit(
    env.TELEGRAM_WEBHOOK_INSTALL_RATE_LIMIT,
    INSTALL_RATE_LIMIT_KEY,
  );
  if (!verdict.allowed) {
    return {
      status: 429,
      headers: rateLimitHeaders(verdict.retryAfterSec),
      body: {
        code: "rate_limited",
        message: "Too many webhook installation requests",
        retryAfterSec: verdict.retryAfterSec,
      },
    };
  }

  const config = validateInstallConfig(env);
  if (!config.ok) {
    return { status: config.status, body: config.body };
  }

  const registered = await verifyAndRegisterWebhook(config, options.fetchImpl ?? fetch);
  if (!registered.ok) {
    return { status: registered.status, body: registered.body };
  }

  await writeTelegramLoginBot(db, {
    botUsername: registered.botUsername,
    webhookUrl: config.webhookUrl,
    nowMs: options.nowMs ?? Date.now(),
  });
  return { status: 200, body: { ok: true, botUsername: registered.botUsername } };
}
