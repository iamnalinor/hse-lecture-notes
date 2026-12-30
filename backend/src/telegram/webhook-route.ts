import type { TrackedD1 } from "../db";
import type { Env, FetchLike } from "../types";

import { formatTelegramDisplayName } from "../auth/complete-login";
import { readBoundedJson } from "../http/request-json";
import { logEvent } from "../logger";
import { isNonEmpty } from "../text";
import { escapeTelegramHtml, sendTelegramMessage } from "./bot-api";
import {
  cancelUndeliverableStart,
  finishStart,
  issueLoginCode,
  releaseUnsentStart,
  releaseUnsentWarning,
  type StartClaim,
  type StartCommand,
} from "./code-repo";
import { isAuthorizedTelegramWebhook } from "./webhook-auth";

const MAX_WEBHOOK_BODY_BYTES = 16_384;
const BOT_MENTION_RE = /^@\w+$/u;
const TOO_MANY_CODES_TEXT = "Слишком много кодов подряд. Попробуй через несколько минут";

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isPositiveSafeInt(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}

function isJsonContentType(request: Request): boolean {
  const header = request.headers.get("Content-Type") ?? "";
  return header.split(";", 1)[0]?.trim().toLowerCase() === "application/json";
}

function isStartCommandText(rawText: unknown): boolean {
  if (typeof rawText !== "string") {
    return false;
  }
  const firstToken = rawText.trim().split(/\s+/u, 1)[0] ?? "";
  const lower = firstToken.toLowerCase();
  return lower === "/start" || (lower.startsWith("/start@") && BOT_MENTION_RE.test(lower.slice(6)));
}

function extractSenderName(from: Record<string, unknown>, telegramId: number): string {
  const first = typeof from.first_name === "string" ? from.first_name.trim() : "";
  const last = typeof from.last_name === "string" ? from.last_name.trim() : "";
  const fullName = [first, last].filter(Boolean).join(" ");
  const username = typeof from.username === "string" ? from.username : null;
  return formatTelegramDisplayName({ telegramId, name: fullName, username });
}

function extractPrivateSender(
  message: Record<string, unknown>,
): null | { telegramId: number; from: Record<string, unknown> } {
  const chat = isRecord(message.chat) ? message.chat : null;
  const from = isRecord(message.from) ? message.from : null;
  return chat?.type === "private" &&
    from?.is_bot === false &&
    isPositiveSafeInt(chat.id) &&
    isPositiveSafeInt(from.id) &&
    chat.id === from.id
    ? { telegramId: from.id, from }
    : null;
}

function parseStartCommand(body: Record<string, unknown>): null | StartCommand {
  if (
    !isRecord(body.message) ||
    !isPositiveSafeInt(body.message.message_id) ||
    !isStartCommandText(body.message.text)
  ) {
    return null;
  }
  const sender = extractPrivateSender(body.message);
  if (sender === null) {
    return null;
  }
  return {
    messageId: body.message.message_id,
    telegramId: sender.telegramId,
    telegramName: extractSenderName(sender.from, sender.telegramId),
  };
}

function buildCodeMessagePayload(telegramId: number, code: string) {
  const formatted = `${code.slice(0, 3)} ${code.slice(3)}`;
  const text =
    `Код для входа на hse.nalinor.dev:\n` +
    `<code>${escapeTelegramHtml(formatted)}</code>\n\n` +
    `Действует 5 минут. Никому его не отправляй: по нему войдут в твой аккаунт`;
  return {
    chat_id: telegramId,
    text,
    parse_mode: "HTML" as const,
    disable_web_page_preview: true,
    reply_markup: {
      inline_keyboard: [[{ text: "Скопировать код", copy_text: { text: code } }]],
    },
  };
}

export type WebhookOptions = {
  nowMs?: number;
  fetchImpl?: FetchLike;
  generateCode?: () => string;
};

type DeliveryContext = { env: Env; db: TrackedD1; botToken: string };
type DeliveryOptions = { nowMs: number; fetchImpl: FetchLike; generateCode?: () => string };

type WebhookResponse = { status: number; body: Record<string, unknown> };

const HANDLED: WebhookResponse = { status: 200, body: { ok: true } };
/** Makes Telegram redeliver the command. */
const DELIVERY_FAILED: WebhookResponse = {
  status: 502,
  body: { code: "telegram_delivery_failed", message: "Delivery failed" },
};

/** The bot is blocked or the chat is gone, so another delivery cannot succeed either. */
function isUndeliverable(sent: { ok: boolean; status?: number }): boolean {
  return !sent.ok && (sent.status === 400 || sent.status === 403);
}

/** The answer is already sent. Failing now would make Telegram redeliver the command. */
async function finishAnsweredStart(db: TrackedD1, claim: StartClaim): Promise<void> {
  try {
    await finishStart(db, claim);
  } catch {
    logEvent("error", "telegram_start_finish_failed");
  }
}

async function sendIssuedCode(
  { db, botToken }: DeliveryContext,
  { code, claim }: { code: string; claim: StartClaim },
  fetchImpl: FetchLike,
): Promise<WebhookResponse> {
  const payload = buildCodeMessagePayload(claim.telegramId, code);
  const sent = await sendTelegramMessage(botToken, payload, fetchImpl);
  if (sent.ok) {
    await finishAnsweredStart(db, claim);
    return HANDLED;
  }
  if (isUndeliverable(sent)) {
    await cancelUndeliverableStart(db, claim);
    return HANDLED;
  }
  await releaseUnsentStart(db, claim);
  return DELIVERY_FAILED;
}

async function answerRefusedStart(
  { db, botToken }: DeliveryContext,
  { claim, shouldWarn }: { claim: StartClaim; shouldWarn: boolean },
  fetchImpl: FetchLike,
): Promise<WebhookResponse> {
  if (shouldWarn) {
    const sent = await sendTelegramMessage(
      botToken,
      { chat_id: claim.telegramId, text: TOO_MANY_CODES_TEXT, disable_web_page_preview: true },
      fetchImpl,
    );
    if (!sent.ok && !isUndeliverable(sent)) {
      await releaseUnsentWarning(db, claim);
      return DELIVERY_FAILED;
    }
  }
  await finishAnsweredStart(db, claim);
  return HANDLED;
}

async function deliverCodeForStart(
  context: DeliveryContext,
  command: StartCommand,
  { nowMs, fetchImpl, generateCode }: DeliveryOptions,
): Promise<WebhookResponse> {
  const { env, db } = context;
  const result = await issueLoginCode(db, env.ALLOWANCE_JWT_SECRET, {
    command,
    nowMs,
    ...(generateCode !== undefined && { generateCode }),
  });
  switch (result.kind) {
    case "issued": {
      return await sendIssuedCode(context, result, fetchImpl);
    }
    case "refused": {
      return await answerRefusedStart(context, result, fetchImpl);
    }
    case "busy": {
      return { status: 503, body: { code: "start_in_progress", message: "Already in progress" } };
    }
    case "handled": {
      return HANDLED;
    }
  }
}

async function readAuthorizedWebhookBody(
  env: Env,
  request: Request,
): Promise<
  | { ok: false; response: WebhookResponse }
  | { ok: true; body: Record<string, unknown>; botToken: string }
> {
  const isAuthorized = await isAuthorizedTelegramWebhook(env.TELEGRAM_BOT_TOKEN, request);
  const botToken = env.TELEGRAM_BOT_TOKEN?.trim() ?? "";
  if (!isAuthorized || !isNonEmpty(botToken)) {
    return {
      ok: false,
      response: { status: 403, body: { code: "forbidden", message: "Forbidden" } },
    };
  }
  if (!isJsonContentType(request)) {
    return {
      ok: false,
      response: {
        status: 415,
        body: { code: "unsupported_media_type", message: "JSON body required" },
      },
    };
  }
  const body = await readBoundedJson(request, MAX_WEBHOOK_BODY_BYTES);
  if (body === null) {
    // Too large to be a /start or malformed. An error would only make Telegram redeliver it.
    logEvent("warn", "telegram_update_skipped");
    return { ok: false, response: HANDLED };
  }
  return { ok: true, body, botToken };
}

export async function handleTelegramWebhook(
  context: { env: Env; db: TrackedD1; request: Request },
  options: WebhookOptions = {},
): Promise<WebhookResponse> {
  const parsed = await readAuthorizedWebhookBody(context.env, context.request);
  if (!parsed.ok) {
    return parsed.response;
  }
  const command = parseStartCommand(parsed.body);
  if (command === null) {
    return { status: 200, body: { ok: true } };
  }
  return await deliverCodeForStart(
    { env: context.env, db: context.db, botToken: parsed.botToken },
    command,
    {
      nowMs: options.nowMs ?? Date.now(),
      fetchImpl: options.fetchImpl ?? fetch,
      ...(options.generateCode !== undefined && { generateCode: options.generateCode }),
    },
  );
}
