import { describe, expect, spyOn, test } from "bun:test";

import { mintBrowserToken } from "../../src/crypto";
import { TrackedD1 } from "../../src/db";
import { handleTelegramCodeLogin } from "../../src/telegram/login-route";
import { SqliteD1Shim } from "../support/d1";
import { makeTestEnv } from "../support/env";
import { codeLoginRequest, giveCode, noopFetch } from "../support/telegram-login";

describe("Telegram code guessing limits", () => {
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

  test("limits browsers without a token by network", async () => {
    const shim = new SqliteD1Shim();
    const db = new TrackedD1(shim.asD1());
    const env = makeTestEnv(shim.asD1());
    const statuses: number[] = [];
    for (let attempt = 0; attempt < 31; attempt += 1) {
      const res = await handleTelegramCodeLogin({
        env,
        db,
        request: codeLoginRequest(),
        body: { code: "999999" },
      });
      statuses.push(res.status);
    }
    expect(statuses).toEqual([...Array.from({ length: 30 }, () => 401), 429]);
    // Such a browser gets no row of its own, so refused guesses do not fill the table.
    expect(
      shim.sqlite.query("SELECT COUNT(*) AS rows FROM telegram_code_rate_limits").get(),
    ).toEqual({ rows: 2 });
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
});
