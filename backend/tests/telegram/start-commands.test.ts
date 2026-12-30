import { describe, expect, spyOn, test } from "bun:test";

import type { FetchLike } from "../../src/types";

import { TrackedD1 } from "../../src/db";
import { hashLoginCode, START_CLAIM_MS } from "../../src/telegram/code-repo";
import { handleTelegramWebhook } from "../../src/telegram/webhook-route";
import { SqliteD1Shim } from "../support/d1";
import { makeTestEnv } from "../support/env";
import {
  parseJsonBody,
  recordingBot,
  startUpdate,
  textField,
  webhookRequest,
} from "../support/telegram-webhook";

const NOW = 1_700_000_000_000;

/** A webhook over its own database, with a bot whose answer status can be changed. */
function setUpWebhook() {
  const shim = new SqliteD1Shim();
  const db = new TrackedD1(shim.asD1());
  const env = makeTestEnv(shim.asD1());
  const bot = { status: 200, sent: [] as string[], onSend: () => undefined as unknown };
  const fetchImpl: FetchLike = async (_input, init) => {
    await Promise.resolve();
    bot.sent.push(textField(parseJsonBody(init)));
    bot.onSend();
    return Response.json({ ok: bot.status === 200, result: {} }, { status: bot.status });
  };
  const deliver = async (
    update: Record<string, unknown>,
    nowMs = NOW,
    generateCode?: () => string,
  ) => {
    const request = await webhookRequest(env.TELEGRAM_BOT_TOKEN ?? "", update);
    const options = { fetchImpl, nowMs, ...(generateCode !== undefined && { generateCode }) };
    return (await handleTelegramWebhook({ env, db, request }, options)).status;
  };
  const activeCodes = () =>
    shim.sqlite.query("SELECT code_hash FROM telegram_login_codes WHERE is_active = 1").all();
  const useCode = () => shim.sqlite.run("UPDATE telegram_login_codes SET is_active = 0");
  const breakUpdates = (table: string) =>
    shim.sqlite.run(
      `CREATE TRIGGER outage BEFORE UPDATE ON ${table}
       BEGIN SELECT RAISE(ABORT, 'D1 unavailable'); END`,
    );
  const repair = () => shim.sqlite.run("DROP TRIGGER outage");
  return { shim, bot, deliver, activeCodes, useCode, breakUpdates, repair };
}

describe("Telegram /start redelivery", () => {
  test("a storage outage neither loses the command nor counts against its limit", async () => {
    const { shim, bot, deliver, repair } = setUpWebhook();
    const update = startUpdate(1);
    shim.sqlite.run(
      `CREATE TRIGGER outage BEFORE INSERT ON telegram_login_codes
       BEGIN SELECT RAISE(ABORT, 'D1 unavailable'); END`,
    );
    for (let i = 0; i < 6; i += 1) {
      await expect(deliver(update)).rejects.toThrow();
    }
    repair();
    expect(await deliver(update)).toBe(200);
    expect(bot.sent).toHaveLength(1);
    expect(bot.sent[0]).toContain("<code>");
  });

  test("a blocked bot finishes the command without a working code", async () => {
    const { bot, deliver, activeCodes } = setUpWebhook();
    const update = startUpdate(1);
    bot.status = 403;
    expect(await deliver(update)).toBe(200);
    expect(await deliver(update, NOW + START_CLAIM_MS)).toBe(200);
    expect(bot.sent).toHaveLength(1);
    expect(activeCodes()).toEqual([]);
  });

  for (const status of [403, 502]) {
    test(`an outage after a failed send (${status}) leaves the command to a later delivery`, async () => {
      const { bot, deliver, activeCodes, breakUpdates, repair } = setUpWebhook();
      const update = startUpdate(1);
      bot.status = status;
      breakUpdates("telegram_login_codes");
      await expect(deliver(update)).rejects.toThrow();
      repair();
      bot.status = 200;
      // The first delivery may still be running, so Telegram is asked to come back.
      expect(await deliver(update, NOW + START_CLAIM_MS - 1)).toBe(503);
      expect(bot.sent).toHaveLength(1);
      expect(await deliver(update, NOW + START_CLAIM_MS)).toBe(200);
      expect(bot.sent).toHaveLength(2);
      expect(activeCodes()).toHaveLength(1);
    });
  }

  test("an outage after the message was sent does not send another code", async () => {
    const { bot, deliver, activeCodes, breakUpdates, repair } = setUpWebhook();
    const log = spyOn(console, "error").mockImplementation(() => undefined);
    try {
      breakUpdates("telegram_code_accounts");
      expect(await deliver(startUpdate(1))).toBe(200);
      repair();
      expect(log).toHaveBeenCalledTimes(1);
      expect(bot.sent).toHaveLength(1);
      expect(activeCodes()).toHaveLength(1);
    } finally {
      log.mockRestore();
    }
  });

  for (const isUsed of [true, false]) {
    test(`a repeated delivery of an unfinished command ${isUsed ? "is silent after its code was used" : "replaces its unused code"}`, async () => {
      const { bot, deliver, activeCodes, useCode, breakUpdates, repair } = setUpWebhook();
      const update = startUpdate(1);
      const log = spyOn(console, "error").mockImplementation(() => undefined);
      try {
        breakUpdates("telegram_code_accounts");
        await deliver(update);
        repair();
      } finally {
        log.mockRestore();
      }
      if (isUsed) {
        useCode();
      }
      expect(await deliver(update, NOW + START_CLAIM_MS)).toBe(200);
      expect(bot.sent).toHaveLength(isUsed ? 1 : 2);
      expect(activeCodes()).toHaveLength(isUsed ? 0 : 1);
    });
  }

  test("finishing a command leaves another account with the same number alone", async () => {
    const { shim, deliver } = setUpWebhook();
    for (let i = 1; i <= 5; i += 1) {
      await deliver(startUpdate(i), NOW, () => `00000${i}`);
    }
    // The refused sixth command draws the number an unfinished command of another account holds.
    const secret = makeTestEnv(shim.asD1()).ALLOWANCE_JWT_SECRET;
    shim.sqlite.run(
      `INSERT INTO telegram_code_accounts
         (telegram_id, last_message_id, claim_code_hash, retry_at, count, window_expires_at)
       VALUES (999, 1, ?, ?, 1, ?)`,
      [await hashLoginCode(secret, "482915"), NOW + START_CLAIM_MS, NOW + START_CLAIM_MS],
    );
    await deliver(startUpdate(6), NOW, () => "482915");
    expect(
      shim.sqlite
        .query("SELECT telegram_id FROM telegram_code_accounts WHERE retry_at IS NOT NULL")
        .all(),
    ).toEqual([{ telegram_id: 999 }]);
  });

  test("an old command gets no code after a newer one, even when the newer code is gone", async () => {
    const { bot, deliver, activeCodes, useCode } = setUpWebhook();
    const [first, second, third] = [startUpdate(1), startUpdate(2), startUpdate(3)];

    // The message arrived and its code was used, but Telegram's answer got lost.
    bot.status = 502;
    bot.onSend = useCode;
    expect(await deliver(first)).toBe(502);
    expect(await deliver(first, NOW + START_CLAIM_MS)).toBe(200);
    expect(bot.sent).toHaveLength(1);

    // Command 2 fails, command 3 gets a code, then command 2 comes again.
    bot.onSend = () => undefined;
    expect(await deliver(second)).toBe(502);
    bot.status = 200;
    expect(await deliver(third)).toBe(200);
    const current = activeCodes();
    expect(current).toHaveLength(1);
    expect(await deliver(second)).toBe(200);
    expect(activeCodes()).toEqual(current);

    useCode();
    expect(await deliver(second)).toBe(200);
    expect(await deliver(second, NOW + 10 * 60_000)).toBe(200);
    expect(bot.sent).toHaveLength(3);
    expect(activeCodes()).toEqual([]);
  });

  test("skips an oversized update instead of asking for it again", async () => {
    const { bot, deliver } = setUpWebhook();
    const log = spyOn(console, "warn").mockImplementation(() => undefined);
    try {
      const update = startUpdate(1, { text: "я".repeat(20_000) });
      expect(await deliver(update)).toBe(200);
      expect(log).toHaveBeenCalledTimes(1);
      expect(bot.sent).toEqual([]);
    } finally {
      log.mockRestore();
    }
  });
});

describe("Telegram /start limit", () => {
  test("concurrent commands cannot exceed it", async () => {
    const { bot, deliver, activeCodes } = setUpWebhook();
    for (let i = 1; i <= 4; i += 1) {
      await deliver(startUpdate(i));
    }
    const statuses = await Promise.all([deliver(startUpdate(5)), deliver(startUpdate(6))]);
    expect(statuses).toEqual([200, 200]);
    expect(bot.sent.filter((text) => text.includes("<code>"))).toHaveLength(5);
    // The refused command leaves the last issued code working.
    expect(activeCodes()).toHaveLength(1);
  });

  test("replacing a code that may have arrived counts against it", async () => {
    const { bot, deliver, activeCodes, breakUpdates, repair } = setUpWebhook();
    for (let i = 1; i <= 4; i += 1) {
      await deliver(startUpdate(i));
    }
    const fifth = startUpdate(5);
    const log = spyOn(console, "error").mockImplementation(() => undefined);
    // The account row exists already, so only the write after the message fails.
    bot.onSend = () => breakUpdates("telegram_code_accounts");
    try {
      expect(await deliver(fifth)).toBe(200);
    } finally {
      log.mockRestore();
    }
    repair();
    bot.onSend = () => undefined;
    const current = activeCodes();
    expect(current).toHaveLength(1);
    expect(await deliver(fifth, NOW + START_CLAIM_MS)).toBe(200);
    expect(bot.sent.filter((text) => text.includes("<code>"))).toHaveLength(5);
    expect(activeCodes()).toEqual(current);
  });

  test("a warning that failed to send is repeated without a code", async () => {
    const { bot, deliver } = setUpWebhook();
    for (let i = 1; i <= 5; i += 1) {
      await deliver(startUpdate(i));
    }
    const update = startUpdate(6);
    bot.status = 502;
    expect(await deliver(update)).toBe(502);
    bot.status = 200;
    expect(await deliver(update)).toBe(200);
    expect(await deliver(update)).toBe(200);
    const warning = "Слишком много кодов подряд. Попробуй через несколько минут";
    expect(bot.sent.slice(5)).toEqual([warning, warning]);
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
