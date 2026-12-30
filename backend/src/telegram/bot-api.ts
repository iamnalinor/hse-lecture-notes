import type { FetchLike } from "../types";

import { isNonEmpty } from "../text";

const BOT_API_TIMEOUT_MS = 15_000;

export type BotApiResult<T> =
  { ok: false; status?: number } | { ok: true; status: number; result: T };

/** Extracts the numeric bot id before the colon of `TELEGRAM_BOT_TOKEN`, or null if malformed. */
export function extractBotIdFromToken(token: null | string | undefined): null | string {
  if (!isNonEmpty(token)) {
    return null;
  }
  const trimmed = token.trim();
  const colon = trimmed.indexOf(":");
  if (colon <= 0 || colon === trimmed.length - 1) {
    return null;
  }
  const botId = trimmed.slice(0, colon);
  return /^\d+$/u.test(botId) ? botId : null;
}

/** Escapes text interpolated into a Telegram Bot API `HTML` message. */
export function escapeTelegramHtml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

/**
Single Bot API transport shared by alerts, login codes, login notifications, and webhook setup.
Never rethrows fetch errors: network diagnostics may include the bot URL and its token.
*/
export async function callTelegramBotApi<T>(
  botToken: string,
  call: { method: string; payload: Record<string, unknown> },
  fetchImpl: FetchLike = fetch,
): Promise<BotApiResult<T>> {
  let status: number | undefined;
  try {
    const response = await fetchImpl(`https://api.telegram.org/bot${botToken}/${call.method}`, {
      method: "POST",
      signal: AbortSignal.timeout(BOT_API_TIMEOUT_MS),
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(call.payload),
    });
    status = response.status;
    if (!response.ok) {
      return { ok: false, status };
    }
    const parsed = await response.json<{ ok?: boolean; result?: T }>();
    return parsed.ok === true
      ? { ok: true, status, result: parsed.result as T }
      : { ok: false, status };
  } catch {
    return status === undefined ? { ok: false } : { ok: false, status };
  }
}

export type SendMessagePayload = {
  chat_id: number | string;
  text: string;
  parse_mode?: "HTML";
  disable_web_page_preview?: boolean;
  reply_markup?: Record<string, unknown>;
};

export async function sendTelegramMessage(
  botToken: string,
  payload: SendMessagePayload,
  fetchImpl: FetchLike = fetch,
): Promise<BotApiResult<unknown>> {
  return await callTelegramBotApi<unknown>(botToken, { method: "sendMessage", payload }, fetchImpl);
}

export type TelegramMeResult = {
  id?: number;
  username?: string;
};

export async function getTelegramMe(
  botToken: string,
  fetchImpl: FetchLike = fetch,
): Promise<BotApiResult<TelegramMeResult>> {
  return await callTelegramBotApi<TelegramMeResult>(
    botToken,
    { method: "getMe", payload: {} },
    fetchImpl,
  );
}

export async function setTelegramWebhook(
  botToken: string,
  params: { url: string; secretToken: string; allowedUpdates: readonly string[] },
  fetchImpl: FetchLike = fetch,
): Promise<BotApiResult<boolean>> {
  return await callTelegramBotApi<boolean>(
    botToken,
    {
      method: "setWebhook",
      payload: {
        url: params.url,
        secret_token: params.secretToken,
        allowed_updates: params.allowedUpdates,
      },
    },
    fetchImpl,
  );
}
