import type { FetchLike } from "../../src/types";

import { deriveWebhookSecret } from "../../src/telegram/webhook-auth";

// eslint-disable-next-line sonarjs/no-hardcoded-ip -- Telegram webhook IPv4 test address inside 149.154.160.0/20
const TELEGRAM_TEST_IP = "149.154.160.10";

export function parseJsonBody(init: RequestInit | undefined): Record<string, unknown> {
  return JSON.parse(typeof init?.body === "string" ? init.body : "{}") as Record<string, unknown>;
}

export function textField(payload: Record<string, unknown> | undefined): string {
  return typeof payload?.text === "string" ? payload.text : "";
}

export async function webhookRequest(
  botToken: string,
  payload: Record<string, unknown>,
): Promise<Request> {
  const secret = await deriveWebhookSecret(botToken);
  return new Request("https://hse-api.nalinor.dev/v1/telegram/webhook", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "CF-Connecting-IP": TELEGRAM_TEST_IP,
      "X-Telegram-Bot-Api-Secret-Token": secret,
    },
    body: JSON.stringify(payload),
  });
}

const messages = { count: 0 };

export function startUpdate(
  updateId: number,
  overrides: {
    chatId?: number;
    fromId?: number;
    isBot?: boolean;
    chatType?: string;
    text?: string;
    firstName?: string;
    lastName?: string;
    username?: string;
  } = {},
): Record<string, unknown> {
  const fromId = overrides.fromId ?? 555_001;
  messages.count += 1;
  return {
    update_id: updateId,
    message: {
      message_id: messages.count,
      chat: { id: overrides.chatId ?? fromId, type: overrides.chatType ?? "private" },
      from: {
        id: fromId,
        is_bot: overrides.isBot ?? false,
        ...(overrides.firstName !== undefined && { first_name: overrides.firstName }),
        ...(overrides.lastName !== undefined && { last_name: overrides.lastName }),
        ...(overrides.username !== undefined && { username: overrides.username }),
      },
      text: overrides.text ?? "/start",
    },
  };
}

export function recordingBot(): { fetchImpl: FetchLike; sent: string[] } {
  const sent: string[] = [];
  const fetchImpl: FetchLike = async (_input, init) => {
    await Promise.resolve();
    sent.push(textField(parseJsonBody(init)));
    return Response.json({ ok: true, result: {} });
  };
  return { fetchImpl, sent };
}
