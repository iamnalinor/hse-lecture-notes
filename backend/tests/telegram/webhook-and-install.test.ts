import { describe, expect, test } from "bun:test";

import type { FetchLike } from "../../src/types";

import { TrackedD1 } from "../../src/db";
import { handleTelegramWebhookInstall } from "../../src/telegram/install-route";
import { handleTelegramCodeAvailability } from "../../src/telegram/login-route";
import { deriveWebhookSecret } from "../../src/telegram/webhook-auth";
import { handleTelegramWebhook } from "../../src/telegram/webhook-route";
import { SqliteD1Shim } from "../support/d1";
import { makeTestEnv } from "../support/env";
import { parseJsonBody, startUpdate, textField, webhookRequest } from "../support/telegram-webhook";

function requestUrl(input: Request | string | URL): string {
  if (typeof input === "string") {
    return input;
  }
  return input instanceof URL ? input.href : input.url;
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

  test("issues formatted code with copy_text button, ignores a repeated delivery, and retries after send failure", async () => {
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

    // A repeated delivery does not issue a second code.
    const dup = await handleTelegramWebhook(
      { env, db, request: await webhookRequest(token, firstPayload) },
      { nowMs: now + 1000, fetchImpl, generateCode: () => "999999" },
    );
    expect(dup.status).toBe(200);
    expect(sentPayloads).toHaveLength(1);

    // A lower update_id (restarted sequence) is accepted: the order comes from message_id.
    const failedPayload = startUpdate(10);
    shouldFail = true;
    const failed = await handleTelegramWebhook(
      { env, db, request: await webhookRequest(token, failedPayload) },
      { nowMs: now + 2000, fetchImpl, generateCode: () => "111222" },
    );
    expect(failed.status).toBe(502);

    // Telegram redelivers it and gets a fresh code.
    shouldFail = false;
    const retried = await handleTelegramWebhook(
      { env, db, request: await webhookRequest(token, failedPayload) },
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
});
