import { describe, expect, test } from "bun:test";

import { verifyCaptchaAllowance } from "../../src/allowance/captcha";
import { handleAllowance } from "../../src/allowance/legacy";
import {
  handleTelegramLogin,
  resolveBrowserToken,
  verifyTelegramIdToken,
  verifyTurnstileToken,
} from "../../src/auth/session";
import { resolveChatIdentity } from "../../src/chat/identity";
import { handleGetThread } from "../../src/chat/thread-route";
import { decodeJwtUnverified, type JwksDocument, mintBrowserToken } from "../../src/crypto";
import { TrackedD1 } from "../../src/db";
import { admitRunAtomic } from "../../src/quotas/admit";
import { loadPolicy } from "../../src/quotas/policy";
import { answering } from "../support/async";
import { SqliteD1Shim } from "../support/d1";
import { makeTestEnv } from "../support/env";
import { generateRs256TestKeyAndJwt } from "../support/jwt";

describe("Session & Telegram login", () => {
  test("accepts only a valid signed browser token supplied by the client", async () => {
    const secret = "browser_secret_12345678901234567890";
    const token = await mintBrowserToken(secret);
    expect(await resolveBrowserToken(secret, token.browserToken)).toEqual({
      status: "ok",
      ...token,
    });
    expect(await resolveBrowserToken(secret, null)).toEqual({ status: "missing" });
    expect(await resolveBrowserToken(secret, undefined)).toEqual({ status: "missing" });
    expect(await resolveBrowserToken(secret, "invalid")).toEqual({ status: "missing" });
    expect(await resolveBrowserToken(secret, `${token.browserToken}tampered`)).toEqual({
      status: "missing",
    });
  });

  test("ignores legacy cookies and never returns browser-token cookies", async () => {
    await Promise.resolve();
    const shim = new SqliteD1Shim();
    const db = new TrackedD1(shim.asD1());
    const env = makeTestEnv(shim.asD1());
    const browser = await mintBrowserToken(env.BROWSER_TOKEN_SECRET);
    const legacy = await mintBrowserToken(env.BROWSER_TOKEN_SECRET);
    const cookie = `browser_token=${encodeURIComponent(legacy.browserToken)}`;
    const missing = await handleTelegramLogin(
      env,
      db,
      new Request("https://api.test/v1/auth/telegram", {
        headers: { Cookie: cookie },
      }),
      {},
    );
    expect(missing.status).toBe(401);

    const request = new Request("https://api.test/v1/allowance", {
      headers: { Cookie: cookie, "X-Browser-Token": browser.browserToken },
    });
    const allowance = await handleAllowance(
      { body: { turnstileToken: "ok" }, db, env, request },
      { turnstileVerifier: answering(() => ({ ok: true })) },
    );
    expect(allowance.status).toBe(200);
    expect(allowance.body.browserToken).toBe(browser.browserToken);
    // The only cookie is the relay's copy of the allowance; a browser token never becomes one.
    const cookieHeader = allowance.headers?.get("Set-Cookie") ?? "";
    expect([...(allowance.headers?.keys() ?? [])]).toEqual(["set-cookie"]);
    expect(cookieHeader).toContain(
      `hse_allowance=${String(allowance.body.allowanceToken)}; HttpOnly;`,
    );
    for (const secret of [browser.browserToken, legacy.browserToken]) {
      expect(cookieHeader).not.toContain(secret);
    }
  });

  test("Telegram login migrates guest threads and running requests, and binds the account to the login browser", async () => {
    await Promise.resolve();
    const shim = new SqliteD1Shim();
    const db = new TrackedD1(shim.asD1());
    const env = makeTestEnv(shim.asD1());
    const now = Math.floor(Date.now() / 1000) * 1000;

    // Seed internal student roster
    await db.run(
      db
        .prepare(
          "INSERT INTO telegram_account_tiers (telegram_id, tier, note, added_at) VALUES (777123, 'student', 'student', ?)",
        )
        .bind(now),
    );

    // 1. Mint guest browserToken & allowance
    const allowReq = new Request("https://hse-api.nalinor.dev/v1/allowance", {
      method: "POST",
      headers: { "CF-Connecting-IP": "192.0.2.1" },
    });
    const allowRes = await handleAllowance(
      {
        body: { turnstileToken: "ok_ts", fingerprint: "fp_1" },
        db,
        env,
        request: allowReq,
      },
      { nowMs: now, turnstileVerifier: answering(() => ({ ok: true })) },
    );
    expect(allowRes.status).toBe(200);
    const browserToken = String(allowRes.body.browserToken);
    const btVerified = await resolveBrowserToken(env.BROWSER_TOKEN_SECRET, browserToken);
    expect(btVerified.status).toBe("ok");
    const browserId = btVerified.status === "ok" ? btVerified.browserId : "";

    // 2. Guest starts an active `running` chat run with clientRequestId = "req-1"
    const policy = await loadPolicy(db);
    const guestAdmit = await admitRunAtomic(db, policy, {
      env,
      axes: {
        tier: "guest",
        telegramId: null,
        browserId,
        ipAddress: "192.0.2.1",
        fingerprint: "fp_1",
      },
      clientRequestId: "req-1",
      payloadHash: "hash-1",
      threadId: null,
      course: "discrete",
      docId: "01_sep04",
      questionText: "Что такое тавтология?",
      quote: null,
      nowMs: now,
    });
    expect(guestAdmit.kind).toBe("admitted");
    if (guestAdmit.kind !== "admitted") {
      throw new Error("expected admitted");
    }

    // Sign in while the guest run is still running.
    const { jwks, jwt: tgIdToken } = await generateRs256TestKeyAndJwt({
      iss: env.TELEGRAM_ISSUER,
      aud: env.TELEGRAM_CLIENT_ID,
      exp: Math.floor((now + 60_000) / 1000),
      id: 777_123,
      sub: "opaque_sub_ignored",
      name: "Иван Студент",
    });

    const loginReq = new Request("https://hse-api.nalinor.dev/v1/auth/telegram", {
      method: "POST",
      headers: { "X-Browser-Token": browserToken },
    });
    // A verified token can expire while key lookup or D1 access is pending.
    const earlier = now - 120_000;
    const expired = await generateRs256TestKeyAndJwt({
      iss: env.TELEGRAM_ISSUER,
      aud: env.TELEGRAM_CLIENT_ID,
      exp: (earlier + 10_000) / 1000,
      id: 777_123,
    });
    const late = await handleTelegramLogin(
      env,
      db,
      loginReq,
      { telegramIdToken: expired.jwt },
      {
        nowMs: earlier,
        jwksOverride: expired.jwks,
      },
    );
    expect(late.status).toBe(401);
    expect(
      shim.sqlite.query("SELECT telegram_id FROM chat_threads WHERE id=?").get(guestAdmit.threadId),
    ).toEqual({ telegram_id: null });
    const loginRes = await handleTelegramLogin(
      env,
      db,
      loginReq,
      { telegramIdToken: tgIdToken },
      { nowMs: now + 2000, jwksOverride: jwks },
    );
    expect(loginRes.status).toBe(200);
    expect(loginRes.body.tier).toBe("student");
    const sessionToken = String(loginRes.body.sessionToken);

    // Second browser (device B) for the SAME Telegram user CANNOT start a second parallel run in the migrated thread!
    const secondBrowser = await mintBrowserToken(env.BROWSER_TOKEN_SECRET);
    const deviceBAdmit = await admitRunAtomic(db, policy, {
      env,
      axes: {
        tier: "student",
        telegramId: 777_123,
        browserId: secondBrowser.browserId,
        ipAddress: "192.0.2.2",
        fingerprint: "",
      },
      clientRequestId: "req-2",
      payloadHash: "hash-2",
      threadId: guestAdmit.threadId,
      course: "discrete",
      docId: "01_sep04",
      questionText: "Второй параллельный вопрос",
      quote: null,
      nowMs: now + 4000,
    });
    expect(deviceBAdmit.kind).toBe("blocked");
    if (deviceBAdmit.kind === "blocked") {
      expect(deviceBAdmit.block.code).toBe("concurrent_run");
    }

    // Retrying the original guest `clientRequestId: "req-1"` AFTER login MUST stay idempotent!
    const retryAfterLogin = await admitRunAtomic(db, policy, {
      env,
      axes: {
        tier: "student",
        telegramId: 777_123,
        browserId,
        ipAddress: "192.0.2.1",
        fingerprint: "fp_1",
      },
      clientRequestId: "req-1",
      payloadHash: "hash-1",
      threadId: null,
      course: "discrete",
      docId: "01_sep04",
      questionText: "Что такое тавтология?",
      quote: null,
      nowMs: now + 5000,
    });
    expect(retryAfterLogin.kind).toBe("duplicate");
    if (retryAfterLogin.kind === "duplicate") {
      expect(retryAfterLogin.runId).toBe(guestAdmit.runId);
    }

    const issueAllowance = async (token: string) =>
      await handleAllowance(
        {
          body: {
            turnstileToken: "ok_ts",
            sessionToken,
            browserToken: token,
            fingerprint: "fp_1",
          },
          db,
          env,
          request: allowReq,
        },
        { nowMs: now + 6000, turnstileVerifier: answering(() => ({ ok: true })) },
      );
    const loggedInAllowance = await issueAllowance(browserToken);
    const token = String(loggedInAllowance.body.allowanceToken);
    // The allowance names the browser only. The account follows the session, which is bound to
    // the browser that logged in: another browser cannot use that session with it.
    const allowance = await verifyCaptchaAllowance(env, token, now + 7000);
    expect(allowance).toEqual({ browserId, fingerprint: "fp_1" });
    expect(decodeJwtUnverified(token)?.payload).not.toHaveProperty("tgId");
    if (allowance === null) {
      throw new Error("Missing allowance");
    }
    expect(await resolveChatIdentity({ env, db, allowance, sessionToken })).toMatchObject({
      telegramId: 777_123,
      tier: "student",
    });
    expect(
      await resolveChatIdentity({
        env,
        db,
        allowance: { ...allowance, browserId: secondBrowser.browserId },
        sessionToken,
      }),
    ).toBe("session_expired");
    expect((await issueAllowance(secondBrowser.browserToken)).body).toMatchObject({
      tier: "guest",
      user: null,
    });

    const historyUrl = new URL(`https://api.test/v1/thread?threadId=${guestAdmit.threadId}`);
    const history = async (browser: string, session: null | string) =>
      await handleGetThread(
        env,
        db,
        new Request(historyUrl, { headers: { "X-Browser-Token": browser } }),
        historyUrl,
        session,
      );
    expect((await history(browserToken, sessionToken)).body.thread).toMatchObject({
      id: guestAdmit.threadId,
      messages: expect.arrayContaining([
        expect.objectContaining({ role: "user", clientRequestId: "req-1" }),
      ]) as unknown,
    });
    expect((await history(browserToken, null)).body.thread).toBeNull();
    expect(await history(secondBrowser.browserToken, sessionToken)).toMatchObject({
      status: 401,
      body: { code: "session_expired" },
    });

    const switched = await generateRs256TestKeyAndJwt({
      iss: env.TELEGRAM_ISSUER,
      aud: env.TELEGRAM_CLIENT_ID,
      exp: (now + 60_000) / 1000,
      id: 777_124,
    });
    const nextLogin = await handleTelegramLogin(
      env,
      db,
      loginReq,
      { telegramIdToken: switched.jwt },
      {
        nowMs: now + 8000,
        jwksOverride: switched.jwks,
      },
    );
    expect(nextLogin.body.user).toMatchObject({ id: 777_124 });
    expect(
      (await history(browserToken, String(nextLogin.body.sessionToken))).body.thread,
    ).toBeNull();
  });

  test("Telegram checks audience and shares a ten-minute JWKS snapshot across failed signatures", async () => {
    const env = makeTestEnv(new SqliteD1Shim().asD1());
    const now = Date.now();
    const { jwt, jwks } = await generateRs256TestKeyAndJwt({
      iss: env.TELEGRAM_ISSUER,
      aud: env.TELEGRAM_CLIENT_ID,
      exp: now / 1000 + 3600,
      id: 42,
    });
    let fetches = 0;
    const fetchKeys = (async () => {
      await Promise.resolve();
      fetches++;
      return Response.json(jwks);
    }) as unknown as typeof fetch;
    expect(
      await verifyTelegramIdToken({ ...env, TELEGRAM_CLIENT_ID: "" }, jwt, now, fetchKeys),
    ).toBeNull();
    expect(await verifyTelegramIdToken(env, "invalid", now, fetchKeys)).toBeNull();
    const nullHeader = [btoa("null"), ...jwt.split(".").slice(1)].join(".");
    expect(await verifyTelegramIdToken(env, nullHeader, now, fetchKeys)).toBeNull();
    expect(fetches).toBe(0);
    expect(
      await verifyTelegramIdToken(
        { ...env, TELEGRAM_CLIENT_ID: "foreign" },
        jwt,
        now,
        fetchKeys,
        jwks,
      ),
    ).toBeNull();
    const broken = `${jwt.slice(0, jwt.lastIndexOf(".") + 1)}AQ`;
    await Promise.all(
      [jwt, broken, broken].map(
        async (token) => await verifyTelegramIdToken(env, token, now, fetchKeys),
      ),
    );
    expect(fetches).toBe(1);
    expect(await verifyTelegramIdToken(env, broken, now + 599_999, fetchKeys)).toBeNull();
    expect(fetches).toBe(1);
    expect((await verifyTelegramIdToken(env, jwt, now + 600_000, fetchKeys))?.telegramId).toBe(42);
    expect(fetches).toBe(2);
  });

  test("a key Telegram has just rotated in is fetched before the cached list expires, once a minute", async () => {
    const env = {
      ...makeTestEnv(new SqliteD1Shim().asD1()),
      TELEGRAM_JWKS_URL: "https://telegram.test/rotated",
    };
    const now = Date.now();
    const { jwt, jwks } = await generateRs256TestKeyAndJwt({
      iss: env.TELEGRAM_ISSUER,
      aud: env.TELEGRAM_CLIENT_ID,
      exp: now / 1000 + 3600,
      id: 42,
    });
    const old = { keys: jwks.keys.map((key) => ({ ...key, kid: "old" })) };
    let served: JwksDocument = old;
    let fetches = 0;
    const fetchKeys = (async (_url: string, init?: RequestInit) => {
      await Promise.resolve();
      expect(init?.signal).toBeInstanceOf(AbortSignal);
      fetches++;
      return Response.json(served);
    }) as unknown as typeof fetch;
    const login = async (after: number) =>
      await verifyTelegramIdToken(env, jwt, now + after, fetchKeys);
    expect(await login(0)).toBeNull();
    served = jwks;
    expect(await login(59_999)).toBeNull();
    expect(fetches).toBe(1);
    const all = await Promise.all([login(60_000), login(60_000)]);
    expect(all.map((user) => user?.telegramId)).toEqual([42, 42]);
    expect(fetches).toBe(2);
  });

  test("Turnstile that does not answer is a refusal with a reason, not an exception", async () => {
    const env = makeTestEnv(new SqliteD1Shim().asD1());
    const broken = (async () => {
      await Promise.resolve();
      throw new DOMException("The operation timed out.", "TimeoutError");
    }) as unknown as typeof fetch;
    expect(await verifyTurnstileToken(env, "token", "203.0.113.7", broken)).toEqual({
      ok: false,
      reason: "siteverify_unavailable",
    });
  });
});
