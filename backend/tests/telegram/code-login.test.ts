import { describe, expect, mock, spyOn, test } from "bun:test";

import type { FetchLike } from "../../src/types";

import { mintBrowserToken } from "../../src/crypto";
import { DbTelemetry, TrackedD1 } from "../../src/db";
import { admitRunAtomic } from "../../src/quotas/admit";
import { loadPolicy } from "../../src/quotas/policy";
import {
  issueLoginCode,
  LOGIN_CODE_RESERVE_MS,
  LOGIN_CODE_TTL_MS,
  purgeExpiredTelegramLoginRows,
} from "../../src/telegram/code-repo";
import { formatLoginNotificationHtml } from "../../src/telegram/login-notify";
import { handleTelegramCodeLogin } from "../../src/telegram/login-route";
import { deriveWebhookSecret } from "../../src/telegram/webhook-auth";
import { SqliteD1Shim } from "../support/d1";
import { makeTestEnv } from "../support/env";

void mock.module("cloudflare:workers", () => ({
  DurableObject: class {
    constructor(
      readonly ctx: unknown,
      readonly env: unknown,
    ) {}
  },
}));
void mock.module("cloudflare:sockets", () => ({ connect: mock() }));
const { default: worker } = await import("../../src/index");

const CHROME_WINDOWS_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/125.0.0.0 Safari/537.36";

const noopFetch: FetchLike = async () => {
  await Promise.resolve();
  return Response.json({ ok: true, result: {} });
};

function parseInitJson(init: RequestInit | undefined): Record<string, unknown> {
  return JSON.parse(typeof init?.body === "string" ? init.body : "{}") as Record<string, unknown>;
}

function codeLoginRequest(browserToken: string, ip = "198.51.100.10"): Request {
  return new Request("https://hse-api.nalinor.dev/v1/auth/telegram-code", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Browser-Token": browserToken,
      "CF-Connecting-IP": ip,
      "User-Agent": CHROME_WINDOWS_UA,
    },
  });
}

const commands = { count: 0 };

/** Issues a code the way a new /start of this account does. */
async function giveCode(
  db: TrackedD1,
  secret: string,
  {
    telegramId,
    telegramName,
    nowMs,
    generateCode,
  }: { telegramId: number; telegramName: string; nowMs: number; generateCode: () => string },
): Promise<string> {
  commands.count += 1;
  const { code } = await issueLoginCode(db, secret, {
    command: { updateId: commands.count, messageId: commands.count, telegramId, telegramName },
    nowMs,
    generateCode,
  });
  return code;
}

describe("Telegram code login", () => {
  test("rejects malformed codes without any D1 write and enforces TTL boundary", async () => {
    const shim = new SqliteD1Shim();
    const env = makeTestEnv(shim.asD1());
    const browser = await mintBrowserToken(env.BROWSER_TOKEN_SECRET);

    for (const badCode of ["", "12345", "1234567", "123 456", "abcdef", 123_456, null, undefined]) {
      const telemetry = new DbTelemetry();
      const db = new TrackedD1(shim.asD1(), telemetry);
      const res = await handleTelegramCodeLogin({
        env,
        db,
        request: codeLoginRequest(browser.browserToken),
        body: { code: badCode },
      });
      expect(res.status).toBe(400);
      expect(res.body.code).toBe("invalid_login_code");
      expect(telemetry.snapshot().rows_written).toBe(0);
      expect(telemetry.snapshot().db_calls).toBe(0);
    }

    const db = new TrackedD1(shim.asD1());
    const issuedAt = 1_700_000_000_000;
    await giveCode(db, env.ALLOWANCE_JWT_SECRET, {
      telegramId: 42,
      telegramName: "Алиса",
      nowMs: issuedAt,
      generateCode: () => "007123",
    });

    // Exact TTL expiry boundary: expires_at === issuedAt + 5 min is rejected.
    const expired = await handleTelegramCodeLogin(
      {
        env,
        db,
        request: codeLoginRequest(browser.browserToken),
        body: { code: "007123" },
      },
      { nowMs: issuedAt + LOGIN_CODE_TTL_MS },
    );
    expect(expired.status).toBe(401);
    expect(expired.body.code).toBe("invalid_login_code");

    // 1 ms before expiry succeeds.
    await giveCode(db, env.ALLOWANCE_JWT_SECRET, {
      telegramId: 42,
      telegramName: "Алиса",
      nowMs: issuedAt,
      generateCode: () => "007124",
    });
    const ok = await handleTelegramCodeLogin(
      {
        env,
        db,
        request: codeLoginRequest(browser.browserToken),
        body: { code: "007124" },
      },
      {
        nowMs: issuedAt + LOGIN_CODE_TTL_MS - 1,
        fetchImpl: async () => {
          await Promise.resolve();
          return Response.json({ ok: true, result: {} });
        },
      },
    );
    expect(ok.status).toBe(200);
    expect(ok.body.user).toEqual({ id: 42, name: "Алиса" });
  });

  test("consumes a code atomically across parallel requests and rejects reuse with 401", async () => {
    const shim = new SqliteD1Shim();
    const db = new TrackedD1(shim.asD1());
    const env = makeTestEnv(shim.asD1());
    const browserA = await mintBrowserToken(env.BROWSER_TOKEN_SECRET);
    const browserB = await mintBrowserToken(env.BROWSER_TOKEN_SECRET);
    const now = 1_700_000_000_000;

    await giveCode(db, env.ALLOWANCE_JWT_SECRET, {
      telegramId: 77,
      telegramName: "Борис",
      nowMs: now,
      generateCode: () => "482915",
    });

    const [first, second] = await Promise.all([
      handleTelegramCodeLogin(
        { env, db, request: codeLoginRequest(browserA.browserToken), body: { code: "482915" } },
        { nowMs: now + 1000, fetchImpl: noopFetch },
      ),
      handleTelegramCodeLogin(
        { env, db, request: codeLoginRequest(browserB.browserToken), body: { code: "482915" } },
        { nowMs: now + 1000, fetchImpl: noopFetch },
      ),
    ]);
    const statuses = [first.status, second.status].toSorted((a, b) => a - b);
    expect(statuses).toEqual([200, 401]);

    // A later reuse also returns 401 invalid_login_code.
    const reuse = await handleTelegramCodeLogin(
      { env, db, request: codeLoginRequest(browserA.browserToken), body: { code: "482915" } },
      { nowMs: now + 2000, fetchImpl: noopFetch },
    );
    expect(reuse.status).toBe(401);
    expect(reuse.body.code).toBe("invalid_login_code");

    // The used number is not handed to another account while the first message can still be tried,
    // even after the code has expired: a slow request with it must not open the other account.
    const queue = ["482915", "482916"];
    const other = await giveCode(db, env.ALLOWANCE_JWT_SECRET, {
      telegramId: 78,
      telegramName: "Вера",
      nowMs: now + LOGIN_CODE_TTL_MS,
      generateCode: () => queue.shift() ?? "000000",
    });
    expect(other).toBe("482916");
  });

  test("a failure while preparing the session leaves the code usable", async () => {
    const shim = new SqliteD1Shim();
    const db = new TrackedD1(shim.asD1());
    const env = makeTestEnv(shim.asD1());
    const browser = await mintBrowserToken(env.BROWSER_TOKEN_SECRET);
    await giveCode(db, env.ALLOWANCE_JWT_SECRET, {
      telegramId: 77,
      telegramName: "Борис",
      nowMs: Date.now(),
      generateCode: () => "482915",
    });
    const login = async () =>
      await handleTelegramCodeLogin(
        { env, db, request: codeLoginRequest(browser.browserToken), body: { code: "482915" } },
        { fetchImpl: noopFetch },
      );

    shim.sqlite.run("ALTER TABLE telegram_account_tiers RENAME TO broken");
    await expect(login()).rejects.toThrow();
    shim.sqlite.run("ALTER TABLE broken RENAME TO telegram_account_tiers");
    expect((await login()).status).toBe(200);
    expect((await login()).status).toBe(401);
  });

  test("a failed refund of the guessing limits does not cost the finished login", async () => {
    const shim = new SqliteD1Shim();
    const db = new TrackedD1(shim.asD1());
    const env = makeTestEnv(shim.asD1());
    const browser = await mintBrowserToken(env.BROWSER_TOKEN_SECRET);
    await giveCode(db, env.ALLOWANCE_JWT_SECRET, {
      telegramId: 77,
      telegramName: "Борис",
      nowMs: Date.now(),
      generateCode: () => "482915",
    });
    shim.sqlite.run(
      `CREATE TRIGGER refuse_refund BEFORE UPDATE ON telegram_code_rate_limits
       WHEN new.count < old.count BEGIN SELECT RAISE(ABORT, 'D1 unavailable'); END`,
    );
    const log = spyOn(console, "error").mockImplementation(() => undefined);
    try {
      const res = await handleTelegramCodeLogin(
        { env, db, request: codeLoginRequest(browser.browserToken), body: { code: "482915" } },
        { fetchImpl: noopFetch },
      );
      expect(res.status).toBe(200);
      expect(log).toHaveBeenCalledTimes(1);
    } finally {
      log.mockRestore();
    }
  });

  test("enforces browser (5), network (30), and global (200) guessing limits without consuming shared limits on success", async () => {
    const shim = new SqliteD1Shim();
    const db = new TrackedD1(shim.asD1());
    const env = makeTestEnv(shim.asD1());
    const now = 1_700_000_000_000;

    // 1. Per-browser limit: 5 wrong guesses block the 6th even with a valid code.
    const browser1 = await mintBrowserToken(env.BROWSER_TOKEN_SECRET);
    await giveCode(db, env.ALLOWANCE_JWT_SECRET, {
      telegramId: 101,
      telegramName: "Студент",
      nowMs: now,
      generateCode: () => "111111",
    });
    for (let i = 0; i < 5; i += 1) {
      const wrong = await handleTelegramCodeLogin(
        {
          env,
          db,
          request: codeLoginRequest(browser1.browserToken, "198.51.100.1"),
          body: { code: "999999" },
        },
        { nowMs: now + i * 1000 },
      );
      expect(wrong.status).toBe(401);
    }
    const browserBlocked = await handleTelegramCodeLogin(
      {
        env,
        db,
        request: codeLoginRequest(browser1.browserToken, "198.51.100.1"),
        body: { code: "111111" },
      },
      { nowMs: now + 10_000 },
    );
    expect(browserBlocked.status).toBe(429);
    expect(browserBlocked.body.code).toBe("login_code_rate_limited");
    expect(Number(browserBlocked.headers?.get("Retry-After"))).toBeGreaterThan(0);

    // 2. Successful logins behind one campus IP must NOT exhaust the 30/5min network limit.
    const campusIp = "203.0.113.50";
    for (let i = 0; i < 32; i += 1) {
      const b = await mintBrowserToken(env.BROWSER_TOKEN_SECRET);
      const code = String(200_000 + i);
      await giveCode(db, env.ALLOWANCE_JWT_SECRET, {
        telegramId: 1000 + i,
        telegramName: `Student ${i}`,
        nowMs: now,
        generateCode: () => code,
      });
      const res = await handleTelegramCodeLogin(
        { env, db, request: codeLoginRequest(b.browserToken, campusIp), body: { code } },
        { nowMs: now + 20_000, fetchImpl: noopFetch },
      );
      expect(res.status).toBe(200);
    }

    // 3. Per-network limit: 30 failed guesses across 6 browsers on one IPv6 /48 block the 31st.
    for (let bIdx = 0; bIdx < 6; bIdx += 1) {
      const b = await mintBrowserToken(env.BROWSER_TOKEN_SECRET);
      for (let attempt = 0; attempt < 5; attempt += 1) {
        const res = await handleTelegramCodeLogin(
          {
            env,
            db,
            request: codeLoginRequest(b.browserToken, `2001:db8:abcd:${bIdx}::1`),
            body: { code: "888888" },
          },
          { nowMs: now + 30_000 },
        );
        expect(res.status).toBe(401);
      }
    }
    const freshCampusBrowser = await mintBrowserToken(env.BROWSER_TOKEN_SECRET);
    const networkBlocked = await handleTelegramCodeLogin(
      {
        env,
        db,
        request: codeLoginRequest(freshCampusBrowser.browserToken, "2001:db8:abcd:ffff::9"),
        body: { code: "111111" },
      },
      { nowMs: now + 31_000 },
    );
    expect(networkBlocked.status).toBe(429);
    expect(networkBlocked.body.code).toBe("login_code_rate_limited");

    // 4. Global limit: 200 failed guesses total (we already did 5 + 30 = 35) -> 165 more then block.
    let remaining = 200 - 35;
    let netCounter = 1;
    while (remaining > 0) {
      const b = await mintBrowserToken(env.BROWSER_TOKEN_SECRET);
      const batch = Math.min(5, remaining);
      for (let i = 0; i < batch; i += 1) {
        const res = await handleTelegramCodeLogin(
          {
            env,
            db,
            request: codeLoginRequest(b.browserToken, `192.0.2.${netCounter % 250}`),
            body: { code: "777777" },
          },
          { nowMs: now + 40_000 },
        );
        expect(res.status).toBe(401);
        remaining -= 1;
      }
      netCounter += 1;
    }
    const globalBrowser = await mintBrowserToken(env.BROWSER_TOKEN_SECRET);
    const globalBlocked = await handleTelegramCodeLogin(
      {
        env,
        db,
        request: codeLoginRequest(globalBrowser.browserToken, "198.51.100.250"),
        body: { code: "111111" },
      },
      { nowMs: now + 41_000 },
    );
    expect(globalBlocked.status).toBe(429);
    expect(globalBlocked.body.code).toBe("login_code_rate_limited");
  });

  test("migrates guest threads/runs and sends notification via defer without failing on delivery error", async () => {
    const shim = new SqliteD1Shim();
    const db = new TrackedD1(shim.asD1());
    const env = makeTestEnv(shim.asD1());
    const now = Date.UTC(2026, 11, 29, 15, 12); // 29 декабря, 18:12 МСК
    const browser = await mintBrowserToken(env.BROWSER_TOKEN_SECRET);

    await db.run(
      db
        .prepare(
          "INSERT INTO telegram_account_tiers (telegram_id, tier, note, added_at) VALUES (888123, 'student', 'roster', ?)",
        )
        .bind(now),
    );
    const policy = await loadPolicy(db);
    const guest = await admitRunAtomic(db, policy, {
      env,
      axes: {
        tier: "guest",
        telegramId: null,
        browserId: browser.browserId,
        ipAddress: "198.51.100.5",
        fingerprint: "fp_code",
      },
      clientRequestId: "guest-req-1",
      payloadHash: "hash-code-1",
      threadId: null,
      course: "algebra",
      docId: "01_sep01",
      questionText: "Что такое группа?",
      quote: null,
      nowMs: now,
    });
    expect(guest.kind).toBe("admitted");
    if (guest.kind !== "admitted") {
      throw new Error("Expected admitted");
    }

    await giveCode(db, env.ALLOWANCE_JWT_SECRET, {
      telegramId: 888_123,
      telegramName: "Мария Соколова",
      nowMs: now,
      generateCode: () => "654321",
    });

    const deferred: Promise<unknown>[] = [];
    const notifications: Record<string, unknown>[] = [];
    const failingNotify: FetchLike = async (_input, init) => {
      await Promise.resolve();
      notifications.push(parseInitJson(init));
      throw new Error(
        "Network failure https://api.telegram.org/bot123456:test_bot_token/sendMessage",
      );
    };

    const res = await handleTelegramCodeLogin(
      {
        env,
        db,
        request: codeLoginRequest(browser.browserToken),
        body: { code: "654321" },
      },
      {
        nowMs: now + 5000,
        fetchImpl: failingNotify,
        defer: (work) => {
          deferred.push(work);
        },
      },
    );
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      browserToken: browser.browserToken,
      tier: "student",
      user: { id: 888_123, name: "Мария Соколова" },
    });
    expect(deferred).toHaveLength(1);
    await Promise.all(deferred);
    expect(notifications).toHaveLength(1);
    expect(notifications[0]).toMatchObject({
      chat_id: 888_123,
      parse_mode: "HTML",
      text: "Выполнен вход на hse.nalinor.dev\n29 декабря, 18:12 МСК. Chrome, Windows",
    });
    expect(notifications[0]?.reply_markup).toBeUndefined();

    // Thread and active run are migrated to the Telegram account.
    expect(
      shim.sqlite
        .query("SELECT telegram_id, browser_id FROM chat_threads WHERE id = ?")
        .get(guest.threadId),
    ).toEqual({ telegram_id: 888_123, browser_id: null });
    expect(
      shim.sqlite.query("SELECT owner_key FROM usage_runs WHERE id = ?").get(guest.runId),
    ).toEqual({ owner_key: "tg:888123" });
  });

  test("formats notification without unknown device parts and escapes HTML", () => {
    const ts = Date.UTC(2026, 11, 29, 15, 12);
    expect(formatLoginNotificationHtml(ts, null)).toBe(
      "Выполнен вход на hse.nalinor.dev\n29 декабря, 18:12 МСК",
    );
    expect(formatLoginNotificationHtml(ts, "CustomAgent/1.0")).toBe(
      "Выполнен вход на hse.nalinor.dev\n29 декабря, 18:12 МСК",
    );
    expect(
      formatLoginNotificationHtml(
        ts,
        "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 Version/17.5 Mobile/15E148 Safari/604.1",
      ),
    ).toBe("Выполнен вход на hse.nalinor.dev\n29 декабря, 18:12 МСК. Safari, iOS");
  });

  test("daily cleanup deletes expired rows and preserves active ones", async () => {
    const shim = new SqliteD1Shim();
    const db = new TrackedD1(shim.asD1());
    const now = 1_700_000_000_000;

    shim.sqlite
      .query(
        "INSERT INTO telegram_login_codes (code_hash, telegram_id, telegram_name, message_id, created_at, expires_at) VALUES ('old', 1, 'A', 1, ?, ?), ('reserved', 2, 'B', 1, ?, ?)",
      )
      .run(0, now - LOGIN_CODE_RESERVE_MS, 0, now - LOGIN_CODE_RESERVE_MS + 1);
    shim.sqlite
      .query(
        "INSERT INTO telegram_webhook_updates (update_id, created_at, expires_at) VALUES (1, ?, ?), (2, ?, ?)",
      )
      .run(now - 600_000, now, now, now + 10_000);

    await purgeExpiredTelegramLoginRows(db, now);

    expect(shim.sqlite.query("SELECT code_hash FROM telegram_login_codes").all()).toEqual([
      { code_hash: "reserved" },
    ]);
    expect(shim.sqlite.query("SELECT update_id FROM telegram_webhook_updates").all()).toEqual([
      { update_id: 2 },
    ]);
  });

  test("never logs codes, bot tokens, message texts, or names across HTTP routes", async () => {
    const shim = new SqliteD1Shim();
    const env = makeTestEnv(shim.asD1());
    const botToken = env.TELEGRAM_BOT_TOKEN ?? "";
    const secret = await deriveWebhookSecret(botToken);
    const browser = await mintBrowserToken(env.BROWSER_TOKEN_SECRET);

    const logs: string[] = [];
    const spies = [
      spyOn(console, "log").mockImplementation((...args: unknown[]) => {
        logs.push(args.map(String).join(" "));
      }),
      spyOn(console, "warn").mockImplementation((...args: unknown[]) => {
        logs.push(args.map(String).join(" "));
      }),
      spyOn(console, "error").mockImplementation((...args: unknown[]) => {
        logs.push(args.map(String).join(" "));
      }),
    ];
    const fetchSpy = spyOn(globalThis, "fetch").mockImplementation((async () => {
      await Promise.resolve();
      throw new Error(`Fetch failed for https://api.telegram.org/bot${botToken}/sendMessage`);
    }) as unknown as typeof fetch);

    const pending: Promise<unknown>[] = [];
    const ctx = {
      waitUntil: (promise: Promise<unknown>) => {
        pending.push(promise);
      },
      passThroughOnException: () => undefined,
    } as unknown as ExecutionContext;

    try {
      await worker.fetch(
        new Request("https://hse-api.nalinor.dev/v1/telegram/webhook", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            // eslint-disable-next-line sonarjs/no-hardcoded-ip -- Telegram webhook IPv4 test address inside 149.154.160.0/20
            "CF-Connecting-IP": "149.154.160.10",
            "X-Telegram-Bot-Api-Secret-Token": secret,
          },
          body: JSON.stringify({
            update_id: 99,
            message: {
              message_id: 1,
              chat: { id: 321, type: "private" },
              from: { id: 321, is_bot: false, first_name: "SecretNameXYZ" },
              text: "/start secret_payload_abc",
            },
          }),
        }),
        env,
        ctx,
      );

      await giveCode(new TrackedD1(shim.asD1()), env.ALLOWANCE_JWT_SECRET, {
        telegramId: 321,
        telegramName: "SecretNameXYZ",
        nowMs: Date.now(),
        generateCode: () => "739104",
      });
      await worker.fetch(
        new Request("https://hse-api.nalinor.dev/v1/auth/telegram-code", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-Browser-Token": browser.browserToken,
            "CF-Connecting-IP": "198.51.100.1",
          },
          body: JSON.stringify({ code: "739104" }),
        }),
        env,
        ctx,
      );
      await Promise.all(pending);
    } finally {
      fetchSpy.mockRestore();
      for (const spy of spies) {
        spy.mockRestore();
      }
    }

    const joined = logs.join("\n");
    for (const sensitive of [
      botToken,
      "test_bot_token",
      "739104",
      "SecretNameXYZ",
      "secret_payload_abc",
      "api.telegram.org/bot",
    ]) {
      expect(joined).not.toContain(sensitive);
    }
  });
});
