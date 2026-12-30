import type { TrackedD1 } from "../db";
import type { Env, FetchLike } from "../types";

import { formatTelegramDisplayName } from "../auth/complete-login";
import { readBoundedJson } from "../http/request-json";
import { isNonEmpty } from "../text";
import { escapeTelegramHtml, sendTelegramMessage } from "./bot-api";
import {
  CODE_ISSUE_LIMIT,
  didClaimWebhookUpdate,
  issueUniqueLoginCode,
  recordCodeIssueAttempt,
  releaseWebhookUpdate,
  rollbackUnsentLoginCode,
} from "./code-repo";
import { isAuthorizedTelegramWebhook } from "./webhook-auth";

const MAX_WEBHOOK_BODY_BYTES = 16_384;
const BOT_MENTION_RE = /^@\w+$/u;
const TOO_MANY_CODES_TEXT = "Слишком много кодов подряд. Попробуй через несколько минут";

type StartCommand = {
  updateId: number;
  telegramId: number;
  telegramName: string;
};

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
    typeof body.update_id !== "number" ||
    !Number.isSafeInteger(body.update_id) ||
    !isRecord(body.message) ||
    !isStartCommandText(body.message.text)
  ) {
    return null;
  }
  const sender = extractPrivateSender(body.message);
  if (sender === null) {
    return null;
  }
  return {
    updateId: body.update_id,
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

async function deliverCodeForStart(
  { env, db, botToken }: { env: Env; db: TrackedD1; botToken: string },
  command: StartCommand,
  {
    nowMs,
    fetchImpl,
    generateCode,
  }: { nowMs: number; fetchImpl: FetchLike; generateCode?: () => string },
): Promise<{ status: number; body: Record<string, unknown> }> {
  const attempt = await recordCodeIssueAttempt(db, { telegramId: command.telegramId, nowMs });
  if (attempt.count > CODE_ISSUE_LIMIT + 1) {
    return { status: 200, body: { ok: true } };
  }
  if (attempt.count === CODE_ISSUE_LIMIT + 1) {
    await sendTelegramMessage(
      botToken,
      { chat_id: command.telegramId, text: TOO_MANY_CODES_TEXT, disable_web_page_preview: true },
      fetchImpl,
    );
    return { status: 200, body: { ok: true } };
  }

  const issued = await issueUniqueLoginCode(db, env.ALLOWANCE_JWT_SECRET, {
    telegramId: command.telegramId,
    telegramName: command.telegramName,
    nowMs,
    ...(generateCode !== undefined && { generateCode }),
  });
  if (issued === null) {
    await rollbackUnsentLoginCode(db, {
      updateId: command.updateId,
      codeHash: "",
      telegramId: command.telegramId,
      windowStart: attempt.windowStart,
    });
    return { status: 503, body: { code: "code_generation_failed", message: "Try again later" } };
  }

  const sent = await sendTelegramMessage(
    botToken,
    buildCodeMessagePayload(command.telegramId, issued.code),
    fetchImpl,
  );
  // 400 and 403: the bot is blocked or the chat is gone, so another delivery cannot succeed either.
  if (sent.ok || sent.status === 400 || sent.status === 403) {
    return { status: 200, body: { ok: true } };
  }
  await rollbackUnsentLoginCode(db, {
    updateId: command.updateId,
    codeHash: issued.codeHash,
    telegramId: command.telegramId,
    windowStart: attempt.windowStart,
  });
  return { status: 502, body: { code: "telegram_delivery_failed", message: "Delivery failed" } };
}

async function readAuthorizedWebhookBody(
  env: Env,
  request: Request,
): Promise<
  | { ok: false; response: { status: number; body: Record<string, unknown> } }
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
    return {
      ok: false,
      response: { status: 400, body: { code: "invalid_json", message: "Invalid JSON body" } },
    };
  }
  return { ok: true, body, botToken };
}

export async function handleTelegramWebhook(
  context: { env: Env; db: TrackedD1; request: Request },
  options: WebhookOptions = {},
): Promise<{ status: number; body: Record<string, unknown> }> {
  const parsed = await readAuthorizedWebhookBody(context.env, context.request);
  if (!parsed.ok) {
    return parsed.response;
  }
  const command = parseStartCommand(parsed.body);
  if (command === null) {
    return { status: 200, body: { ok: true } };
  }
  const nowMs = options.nowMs ?? Date.now();
  const isNewUpdate = await didClaimWebhookUpdate(context.db, {
    updateId: command.updateId,
    nowMs,
  });
  if (!isNewUpdate) {
    return { status: 200, body: { ok: true } };
  }
  try {
    return await deliverCodeForStart(
      { env: context.env, db: context.db, botToken: parsed.botToken },
      command,
      {
        nowMs,
        fetchImpl: options.fetchImpl ?? fetch,
        ...(options.generateCode !== undefined && { generateCode: options.generateCode }),
      },
    );
  } catch (error) {
    await releaseWebhookUpdate(context.db, command.updateId);
    throw error;
  }
}
