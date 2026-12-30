import type { TrackedD1 } from "../db";
import type { Env, FetchLike } from "../types";

import { completeTelegramLogin } from "../auth/complete-login";
import { resolveBrowserToken } from "../auth/session";
import { mintBrowserToken } from "../crypto";
import { clientIp } from "../http/ip-address";
import { logEvent } from "../logger";
import { rateLimitHeaders } from "../rate-limit/limiter";
import { networkKey } from "../rate-limit/network-key";
import { isNonEmpty } from "../text";
import { extractBotIdFromToken } from "./bot-api";
import {
  didConsumeLoginCode,
  findLoginCodeAccount,
  hashLoginCode,
  readTelegramLoginBotUsername,
} from "./code-repo";
import {
  GUESS_LIMIT_BROWSER,
  GUESS_LIMIT_GLOBAL,
  GUESS_LIMIT_NETWORK,
  type GuessSlot,
  refundGuessSlots,
  tryConsumeGuessSlot,
} from "./guess-limits";
import { notifyTelegramLogin } from "./login-notify";

const LOGIN_CODE_RE = /^\d{6}$/u;
const INVALID_CODE_MESSAGE = "Код не подошел или устарел. Отправь боту /start, придет новый.";
const INVALID_CODE_RESPONSE = {
  status: 401,
  body: { code: "invalid_login_code", message: INVALID_CODE_MESSAGE },
};
const RATE_LIMITED_MESSAGE = "Слишком много попыток входа. Попробуй позже.";
const UNAVAILABLE_MESSAGE = "Вход по коду сейчас недоступен.";

export async function handleTelegramCodeAvailability(
  env: Env,
  db: TrackedD1,
): Promise<{ status: number; body: Record<string, unknown> }> {
  const tokenBotId = extractBotIdFromToken(env.TELEGRAM_BOT_TOKEN);
  if (tokenBotId === null || tokenBotId !== env.TELEGRAM_CLIENT_ID.trim()) {
    return {
      status: 503,
      body: { code: "telegram_code_unavailable", message: UNAVAILABLE_MESSAGE },
    };
  }
  const botUsername = await readTelegramLoginBotUsername(db);
  if (!isNonEmpty(botUsername)) {
    return {
      status: 503,
      body: { code: "telegram_code_unavailable", message: UNAVAILABLE_MESSAGE },
    };
  }
  return { status: 200, body: { botUsername } };
}

type GuessReservation =
  | { allowed: false; retryAfterSec: number }
  | { allowed: true; sharedSlots: GuessSlot[]; browserSlot: GuessSlot };

async function reserveGuessLimits(
  db: TrackedD1,
  { browserId, netKey, nowMs }: { browserId: string; netKey: string; nowMs: number },
): Promise<GuessReservation> {
  const browser = await tryConsumeGuessSlot(db, {
    scopeKey: `br:${browserId}`,
    limit: GUESS_LIMIT_BROWSER,
    nowMs,
  });
  if (!browser.allowed) {
    return browser;
  }

  const network = await tryConsumeGuessSlot(db, {
    scopeKey: `net:${netKey}`,
    limit: GUESS_LIMIT_NETWORK,
    nowMs,
  });
  if (!network.allowed) {
    await refundGuessSlots(db, [browser.slot]);
    return network;
  }

  const global = await tryConsumeGuessSlot(db, {
    scopeKey: "global",
    limit: GUESS_LIMIT_GLOBAL,
    nowMs,
  });
  if (!global.allowed) {
    await refundGuessSlots(db, [browser.slot, network.slot]);
    return global;
  }

  return { allowed: true, browserSlot: browser.slot, sharedSlots: [network.slot, global.slot] };
}

export type CodeLoginOptions = {
  nowMs?: number;
  fetchImpl?: FetchLike;
  defer?: (work: Promise<unknown>) => void;
};

async function finishCodeLogin(
  context: { env: Env; db: TrackedD1; request: Request },
  resolved: {
    browser: { browserId: string; browserToken: string };
    account: { telegramId: number; telegramName: string };
    codeHash: string;
    slots: GuessSlot[];
    nowMs: number;
  },
  options: CodeLoginOptions,
): Promise<{ status: number; body: Record<string, unknown> }> {
  const completed = await completeTelegramLogin(
    { env: context.env, db: context.db },
    {
      browser: resolved.browser,
      account: resolved.account,
      nowMs: resolved.nowMs,
      didAcceptCredential: async () =>
        await didConsumeLoginCode(context.db, {
          codeHash: resolved.codeHash,
          nowMs: options.nowMs ?? Date.now(),
        }),
    },
  );
  if (completed === null) {
    return INVALID_CODE_RESPONSE;
  }
  // The code is already used, so a failed refund must not cost the reader the finished login.
  try {
    await refundGuessSlots(context.db, resolved.slots);
  } catch {
    logEvent("error", "telegram_guess_refund_failed");
  }
  const notification = notifyTelegramLogin(
    context.env,
    {
      telegramId: resolved.account.telegramId,
      nowMs: resolved.nowMs,
      ip: clientIp(context.request),
      userAgent: context.request.headers.get("User-Agent"),
    },
    options.fetchImpl ?? fetch,
  );
  if (options.defer === undefined) {
    await notification;
  } else {
    options.defer(notification);
  }
  return completed;
}

export async function handleTelegramCodeLogin(
  context: { env: Env; db: TrackedD1; request: Request; body: { code?: unknown } },
  options: CodeLoginOptions = {},
): Promise<{ status: number; body: Record<string, unknown>; headers?: Headers }> {
  const { env, db, request, body } = context;
  // Reject malformed codes before touching D1 so garbage cannot spend D1 writes or rate limits.
  const code = typeof body.code === "string" ? body.code : "";
  if (!LOGIN_CODE_RE.test(code)) {
    return { status: 400, body: { code: "invalid_login_code", message: INVALID_CODE_MESSAGE } };
  }

  const nowMs = options.nowMs ?? Date.now();
  // The code is the credential here, so a new browser gets its token without Turnstile: the limits by
  // network and in total hold back guessing. Questions still need the allowance of a checked browser.
  const known = await resolveBrowserToken(
    env.BROWSER_TOKEN_SECRET,
    request.headers.get("X-Browser-Token"),
  );
  const browser = known.status === "ok" ? known : await mintBrowserToken(env.BROWSER_TOKEN_SECRET);
  const limits = await reserveGuessLimits(db, {
    browserId: browser.browserId,
    netKey: networkKey(clientIp(request)),
    nowMs,
  });
  if (!limits.allowed) {
    return {
      status: 429,
      headers: rateLimitHeaders(limits.retryAfterSec),
      body: {
        code: "login_code_rate_limited",
        message: RATE_LIMITED_MESSAGE,
        retryAfterSec: limits.retryAfterSec,
      },
    };
  }

  const codeHash = await hashLoginCode(env.ALLOWANCE_JWT_SECRET, code);
  const account = await findLoginCodeAccount(db, { codeHash, nowMs });
  return account === null
    ? INVALID_CODE_RESPONSE
    : await finishCodeLogin(
        context,
        {
          browser,
          account,
          codeHash,
          slots: [limits.browserSlot, ...limits.sharedSlots],
          nowMs,
        },
        options,
      );
}
