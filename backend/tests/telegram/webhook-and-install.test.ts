import { describe, expect, test } from "bun:test";

import type { FetchLike } from "../../src/types";

import { TrackedD1 } from "../../src/db";
import { handleTelegramWebhookInstall } from "../../src/telegram/install-route";
import { handleTelegramCodeAvailability } from "../../src/telegram/login-route";
import { deriveWebhookSecret } from "../../src/telegram/webhook-auth";
import { handleTelegramWebhook } from "../../src/telegram/webhook-route";
import { SqliteD1Shim } from "../support/d1";
import { makeTestEnv } from "../support/env";

// eslint-disable-next-line sonarjs/no-hardcoded-ip -- Telegram webhook IPv4 test address inside 149.154.160.0/20
const TELEGRAM_TEST_IP = "149.154.160.10";

function parseJsonBody(init: RequestInit | undefined): Record<string, unknown> {
  return JSON.parse(typeof init?.body === "string" ? init.body : "{}") as Record<string, unknown>;
}

function requestUrl(input: Request | string | URL): string {
  if (typeof input === "string") {
    return input;
  }
  return input instanceof URL ? input.href : input.url;
}

function textField(payload: Record<string, unknown> | undefined): string {
  return typeof payload?.text === "string" ? payload.text : "";
}

async function webhookRequest(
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

function startUpdate(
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

function recordingBot(): { fetchImpl: FetchLike; sent: string[] } {
  const sent: string[] = [];
  const fetchImpl: FetchLike = async (_input, init) => {
    await Promise.resolve();
    sent.push(textField(parseJsonBody(init)));
    return Response.json({ ok: true, result: {} });
  };
  return { fetchImpl, sent };
}

describe("Telegram webhook installation & availability", () => {
  test("refuses to install when TELEGRAM_BOT_TOKEN belongs to another bot", async () => {
    const shim = new SqliteD1Shim();
    const db = new TrackedD1(shim.asD1());
    const env = {
      ...makeTestEnv(shim.asD1()),
      TELEGRAM_CLIENT_ID: "123456",
      TELEGRAM_BOT_TOKEN: "999999:foreign_bot_token",
    };
    let calls = 0;
    const fetchImpl: FetchLike = async () => {
      await Promise.resolve();
      calls += 1;
      return Response.json({ ok: true, result: {} });
    };

    const res = await handleTelegramWebhookInstall(env, db, { fetchImpl });
    expect(res.status).toBe(409);
    expect(res.body.code).toBe("bot_id_mismatch");
    expect(calls).toBe(0);
    expect((await handleTelegramCodeAvailability(env, db)).status).toBe(503);
  });

  test("saves username only after getMe and setWebhook succeed and enforces rate limit", async () => {
    const shim = new SqliteD1Shim();
    const db = new TrackedD1(shim.asD1());
    const env = makeTestEnv(shim.asD1());
    const calls: { url: string; body: Record<string, unknown> }[] = [];
    let shouldFailSetWebhook = true;

    const fetchImpl: FetchLike = async (input, init) => {
      await Promise.resolve();
      const url = requestUrl(input);
      const body = parseJsonBody(init);
      calls.push({ url, body });
      if (url.endsWith("/getMe")) {
        return Response.json({ ok: true, result: { id: 123_456, username: "hse_notes_bot" } });
      }
      if (shouldFailSetWebhook) {
        return Response.json({ ok: false, description: "error" }, { status: 500 });
      }
      return Response.json({ ok: true, result: true });
    };

    expect((await handleTelegramCodeAvailability(env, db)).status).toBe(503);

    const failed = await handleTelegramWebhookInstall(env, db, { fetchImpl });
    expect(failed.status).toBe(502);
    expect((await handleTelegramCodeAvailability(env, db)).status).toBe(503);

    shouldFailSetWebhook = false;
    const ok = await handleTelegramWebhookInstall(env, db, { fetchImpl, nowMs: 1000 });
    expect(ok).toEqual({ status: 200, body: { ok: true, botUsername: "hse_notes_bot" } });
    expect(await handleTelegramCodeAvailability(env, db)).toEqual({
      status: 200,
      body: { botUsername: "hse_notes_bot" },
    });

    const webhookCall = calls.at(-1);
    expect(webhookCall?.url).toBe("https://api.telegram.org/bot123456:test_bot_token/setWebhook");
    expect(webhookCall?.body).toEqual({
      url: "https://hse-api.nalinor.dev/v1/telegram/webhook",
      secret_token: await deriveWebhookSecret(env.TELEGRAM_BOT_TOKEN ?? ""),
      allowed_updates: ["message"],
    });

    // Idempotent until the 6/min rate limit is exhausted.
    for (let i = 0; i < 4; i += 1) {
      expect((await handleTelegramWebhookInstall(env, db, { fetchImpl })).status).toBe(200);
    }
    const limited = await handleTelegramWebhookInstall(env, db, { fetchImpl });
    expect(limited.status).toBe(429);
    expect(limited.headers?.get("Retry-After")).toBe("60");
  });
});

describe("Telegram webhook /start handling", () => {
  test("ignores non-private, bot, mismatched chat, and non-/start updates with 200", async () => {
    const shim = new SqliteD1Shim();
    const db = new TrackedD1(shim.asD1());
    const env = makeTestEnv(shim.asD1());
    const token = env.TELEGRAM_BOT_TOKEN ?? "";
    let sent = 0;
    const fetchImpl: FetchLike = async () => {
      await Promise.resolve();
      sent += 1;
      return Response.json({ ok: true, result: {} });
    };

    const ignored = [
      startUpdate(1, { chatType: "group" }),
      startUpdate(2, { isBot: true }),
      startUpdate(3, { chatId: 1, fromId: 2 }),
      startUpdate(4, { text: "/help" }),
      startUpdate(5, { text: "/starter" }),
      { update_id: 6, edited_message: { text: "/start" } },
    ];
    for (const payload of ignored) {
      const res = await handleTelegramWebhook(
        { env, db, request: await webhookRequest(token, payload) },
        { fetchImpl },
      );
      expect(res).toEqual({ status: 200, body: { ok: true } });
    }
    expect(sent).toBe(0);
    expect(shim.sqlite.query("SELECT count(*) AS n FROM telegram_login_codes").get()).toEqual({
      n: 0,
    });
  });

  test("issues formatted code with copy_text button, deduplicates update_id, and retries after send failure", async () => {
    const shim = new SqliteD1Shim();
    const db = new TrackedD1(shim.asD1());
    const env = makeTestEnv(shim.asD1());
    const token = env.TELEGRAM_BOT_TOKEN ?? "";
    const sentPayloads: Record<string, unknown>[] = [];
    let shouldFail = false;

    const fetchImpl: FetchLike = async (_input, init) => {
      await Promise.resolve();
      if (shouldFail) {
        return new Response("upstream down", { status: 500 });
      }
      sentPayloads.push(parseJsonBody(init));
      return Response.json({ ok: true, result: { message_id: 1 } });
    };

    const now = 1_700_000_000_000;
    const firstPayload = startUpdate(500, {
      text: "/start@hse_notes_bot payload",
      firstName: "Иван",
      lastName: "Петров",
    });
    const res1 = await handleTelegramWebhook(
      { env, db, request: await webhookRequest(token, firstPayload) },
      { nowMs: now, fetchImpl, generateCode: () => "042915" },
    );
    expect(res1.status).toBe(200);
    expect(sentPayloads).toHaveLength(1);
    expect(sentPayloads[0]).toMatchObject({
      chat_id: 555_001,
      parse_mode: "HTML",
      disable_web_page_preview: true,
      reply_markup: {
        inline_keyboard: [[{ text: "Скопировать код", copy_text: { text: "042915" } }]],
      },
    });
    const text = textField(sentPayloads[0]);
    expect(text).toContain("<code>042 915</code>");
    expect(text).toContain("Действует 5 минут.");
    expect(text).not.toContain("ё");

    // Raw code must never be stored in D1.
    const row = shim.sqlite
      .query("SELECT code_hash, telegram_name FROM telegram_login_codes")
      .get() as { code_hash: string; telegram_name: string };
    expect(row.code_hash).toMatch(/^[0-9a-f]{64}$/u);
    expect(row.code_hash).not.toContain("042915");
    expect(row.telegram_name).toBe("Иван Петров");

    // Duplicate update_id does not issue a second code.
    const dup = await handleTelegramWebhook(
      { env, db, request: await webhookRequest(token, firstPayload) },
      { nowMs: now + 1000, fetchImpl, generateCode: () => "999999" },
    );
    expect(dup.status).toBe(200);
    expect(sentPayloads).toHaveLength(1);

    // Lower update_id (restarted sequence) is accepted because comparison is by equality, not order.
    shouldFail = true;
    const failed = await handleTelegramWebhook(
      { env, db, request: await webhookRequest(token, startUpdate(10)) },
      { nowMs: now + 2000, fetchImpl, generateCode: () => "111222" },
    );
    expect(failed.status).toBe(502);

    // Telegram retries update_id=10 and gets a fresh code.
    shouldFail = false;
    const retried = await handleTelegramWebhook(
      { env, db, request: await webhookRequest(token, startUpdate(10)) },
      { nowMs: now + 3000, fetchImpl, generateCode: () => "333444" },
    );
    expect(retried.status).toBe(200);
    expect(sentPayloads).toHaveLength(2);
    expect(textField(sentPayloads[1])).toContain("<code>333 444</code>");
  });

  test("cancels previous code for the same account and regenerates on active collision across accounts", async () => {
    const shim = new SqliteD1Shim();
    const db = new TrackedD1(shim.asD1());
    const env = makeTestEnv(shim.asD1());
    const token = env.TELEGRAM_BOT_TOKEN ?? "";
    const sent: Record<string, unknown>[] = [];
    const fetchImpl: FetchLike = async (_input, init) => {
      await Promise.resolve();
      sent.push(parseJsonBody(init));
      return Response.json({ ok: true, result: {} });
    };

    const now = 1_700_000_000_000;
    await handleTelegramWebhook(
      { env, db, request: await webhookRequest(token, startUpdate(1, { fromId: 100 })) },
      { nowMs: now, fetchImpl, generateCode: () => "111111" },
    );
    await handleTelegramWebhook(
      { env, db, request: await webhookRequest(token, startUpdate(2, { fromId: 100 })) },
      { nowMs: now + 1000, fetchImpl, generateCode: () => "222222" },
    );
    expect(
      shim.sqlite
        .query(
          "SELECT count(*) AS n FROM telegram_login_codes WHERE telegram_id = 100 AND is_active = 1",
        )
        .get(),
    ).toEqual({ n: 1 });

    // The second account gets neither the active "222222" nor the cancelled "111111": both are
    // still in the first account's chat and would let its owner in.
    const queue = ["222222", "111111", "333333"];
    await handleTelegramWebhook(
      { env, db, request: await webhookRequest(token, startUpdate(3, { fromId: 200 })) },
      {
        nowMs: now + 2000,
        fetchImpl,
        generateCode: () => queue.shift() ?? "444444",
      },
    );
    expect(textField(sent.at(-1))).toContain("<code>333 333</code>");
    expect(
      shim.sqlite.query("SELECT count(*) AS n FROM telegram_login_codes WHERE is_active = 1").get(),
    ).toEqual({ n: 2 });

    // A day after it expired the number is free again.
    await handleTelegramWebhook(
      { env, db, request: await webhookRequest(token, startUpdate(4, { fromId: 300 })) },
      { nowMs: now + 5 * 60_000 + 86_400_000, fetchImpl, generateCode: () => "111111" },
    );
    expect(textField(sent.at(-1))).toContain("<code>111 111</code>");
  });

  test("a storage failure leaves the update to redelivery, a blocked bot does not", async () => {
    const shim = new SqliteD1Shim();
    const db = new TrackedD1(shim.asD1());
    const env = makeTestEnv(shim.asD1());
    const token = env.TELEGRAM_BOT_TOKEN ?? "";
    let status = 200;
    let sent = 0;
    const fetchImpl: FetchLike = async () => {
      await Promise.resolve();
      sent += 1;
      return Response.json({ ok: status === 200, result: {} }, { status });
    };
    const deliver = async (updateId: number) =>
      await handleTelegramWebhook(
        { env, db, request: await webhookRequest(token, startUpdate(updateId)) },
        { fetchImpl },
      );

    shim.sqlite.run("ALTER TABLE telegram_login_codes RENAME TO broken");
    await expect(deliver(1)).rejects.toThrow();
    shim.sqlite.run("ALTER TABLE broken RENAME TO telegram_login_codes");
    expect((await deliver(1)).status).toBe(200);
    expect(sent).toBe(1);

    status = 403;
    expect((await deliver(2)).status).toBe(200);
    expect((await deliver(2)).status).toBe(200);
    expect(sent).toBe(2);
    // Nobody received this code.
    expect(
      shim.sqlite.query("SELECT 1 FROM telegram_login_codes WHERE is_active = 1").get(),
    ).toBeNull();
  });

  test("a storage outage neither loses the command nor counts against its limit", async () => {
    const shim = new SqliteD1Shim();
    const db = new TrackedD1(shim.asD1());
    const env = makeTestEnv(shim.asD1());
    const token = env.TELEGRAM_BOT_TOKEN ?? "";
    const { fetchImpl, sent } = recordingBot();
    const update = startUpdate(1);
    const deliver = async () =>
      await handleTelegramWebhook(
        { env, db, request: await webhookRequest(token, update) },
        { fetchImpl, generateCode: () => "123456" },
      );

    shim.sqlite.run(
      `CREATE TRIGGER refuse_code BEFORE INSERT ON telegram_login_codes
       BEGIN SELECT RAISE(ABORT, 'D1 unavailable'); END`,
    );
    for (let i = 0; i < 6; i += 1) {
      await expect(deliver()).rejects.toThrow();
    }
    shim.sqlite.run("DROP TRIGGER refuse_code");
    expect((await deliver()).status).toBe(200);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toContain("<code>123 456</code>");
  });

  test("a redelivered command replaces neither a used code nor the code of a newer command", async () => {
    const shim = new SqliteD1Shim();
    const db = new TrackedD1(shim.asD1());
    const env = makeTestEnv(shim.asD1());
    const token = env.TELEGRAM_BOT_TOKEN ?? "";
    let sent = 0;
    let status = 502;
    let isCodeUsedOnArrival = true;
    const fetchImpl: FetchLike = async () => {
      await Promise.resolve();
      sent += 1;
      if (isCodeUsedOnArrival) {
        shim.sqlite.run("UPDATE telegram_login_codes SET is_active = 0");
      }
      return Response.json({ ok: status === 200, result: {} }, { status });
    };
    const [first, second, third] = [startUpdate(1), startUpdate(2), startUpdate(3)];
    const deliver = async (update: Record<string, unknown>) =>
      await handleTelegramWebhook(
        { env, db, request: await webhookRequest(token, update) },
        { fetchImpl },
      );

    // The message arrived and its code was used, but Telegram's answer got lost.
    expect((await deliver(first)).status).toBe(502);
    expect((await deliver(first)).status).toBe(200);
    expect(sent).toBe(1);

    // Command 2 fails, command 3 gets a code, then command 2 comes again.
    isCodeUsedOnArrival = false;
    expect((await deliver(second)).status).toBe(502);
    status = 200;
    expect((await deliver(third)).status).toBe(200);
    const active = shim.sqlite.query(
      "SELECT code_hash FROM telegram_login_codes WHERE is_active = 1",
    );
    const current = active.all();
    expect(current).toHaveLength(1);
    expect((await deliver(second)).status).toBe(200);
    expect(sent).toBe(3);
    expect(active.all()).toEqual(current);
  });

  test("limits issued codes to 5 in 5 minutes, warns once, then stays silent until the window resets", async () => {
    const shim = new SqliteD1Shim();
    const db = new TrackedD1(shim.asD1());
    const env = makeTestEnv(shim.asD1());
    const token = env.TELEGRAM_BOT_TOKEN ?? "";
    const { fetchImpl, sent } = recordingBot();

    const start = 1_700_000_000_000;
    for (let i = 1; i <= 5; i += 1) {
      const res = await handleTelegramWebhook(
        { env, db, request: await webhookRequest(token, startUpdate(i)) },
        { nowMs: start + i * 1000, fetchImpl, generateCode: () => `00000${i}` },
      );
      expect(res.status).toBe(200);
    }
    expect(sent).toHaveLength(5);

    // 6th: sends the warning once.
    await handleTelegramWebhook(
      { env, db, request: await webhookRequest(token, startUpdate(6)) },
      { nowMs: start + 10_000, fetchImpl },
    );
    expect(sent).toHaveLength(6);
    expect(sent[5]).toBe("Слишком много кодов подряд. Попробуй через несколько минут");

    // 7th & 8th inside the window: silent.
    for (const id of [7, 8]) {
      const res = await handleTelegramWebhook(
        { env, db, request: await webhookRequest(token, startUpdate(id)) },
        { nowMs: start + 20_000 + id, fetchImpl },
      );
      expect(res.status).toBe(200);
    }
    expect(sent).toHaveLength(6);

    // After 5 minutes: issues again.
    await handleTelegramWebhook(
      { env, db, request: await webhookRequest(token, startUpdate(9)) },
      { nowMs: start + 5 * 60_000 + 1000, fetchImpl, generateCode: () => "654321" },
    );
    expect(sent).toHaveLength(7);
    expect(sent[6]).toContain("<code>654 321</code>");
  });
});
