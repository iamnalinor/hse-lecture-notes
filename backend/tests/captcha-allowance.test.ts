import { describe, expect, test } from "bun:test";

import type { CaptchaAllowanceJwtPayload, Env, SessionJwtPayload } from "../src/types";

import {
  ALLOWANCE_COOKIE_NAME,
  ALLOWANCE_COOKIE_PATH,
  allowanceCookie,
  readAllowanceCookie,
} from "../src/allowance-cookie";
import {
  type AllowanceRequestBody,
  type AllowanceResult,
  handleAllowance,
} from "../src/allowance-route";
import { resolveBrowserToken } from "../src/auth";
import { verifyAllowanceToken, verifyCaptchaAllowance } from "../src/captcha-allowance";
import { postMessage } from "../src/chat/send-route";
import {
  base64UrlToBytes,
  bytesToBase64Url,
  decodeJwtUnverified,
  mintBrowserToken,
  signHs256Jwt,
} from "../src/crypto";
import { TrackedD1 } from "../src/db";
import { finalizeRunAtomic } from "../src/quotas";
import { SqliteD1Shim } from "./d1-shim";
import { fakeRateLimits } from "./rate-limit-shim";

const secret = "test-captcha-allowance-secret-32-bytes";
const now = 1_800_000_000_000;
const issuedAt = now / 1000;
const expiresAt = issuedAt + 1800;
const student = { id: 777_123, name: "Иван Студент" };
const API = "https://hse-api.nalinor.dev";

type Fixture = { db: TrackedD1; env: Env; shim: SqliteD1Shim };

/** A Worker whose chat runner accepts a run and returns an empty stream. */
function fixture(): Fixture {
  const shim = new SqliteD1Shim();
  const env = {
    DB: shim.asD1(),
    CHAT_RUNNER: {
      idFromName: (runId: string) => runId,
      get: () => ({
        startMessage: async () => new ReadableStream<Uint8Array>(),
      }),
    },
    ALLOWED_ORIGINS: "https://hse.nalinor.dev",
    TURNSTILE_EXPECTED_HOSTNAMES: "hse.nalinor.dev",
    CODEX_OAUTH_CLIENT_ID: "app_test",
    CODEX_RESPONSES_URL: "https://chatgpt.com/backend-api/codex/responses",
    CODEX_TOKEN_URL: "https://auth.openai.com/oauth/token",
    TELEGRAM_JWKS_URL: "https://oauth.telegram.org/.well-known/jwks.json",
    TELEGRAM_ISSUER: "https://oauth.telegram.org",
    ALLOWANCE_JWT_SECRET: secret,
    BROWSER_TOKEN_SECRET: secret,
    CODEX_CREDENTIALS_ENCRYPTION_KEY: "test_codex_enc_secret_32_bytes_minimum_ok",
    TURNSTILE_SECRET_KEY: "test_turnstile_secret",
    TELEGRAM_BOT_TOKEN: "123456:test_bot_token",
    TELEGRAM_CLIENT_ID: "123456",
    OWNER_TELEGRAM_ID: "999001",
    ...fakeRateLimits(),
  } as unknown as Env;
  return { db: new TrackedD1(shim.asD1()), env, shim };
}

const allowanceRequest = () =>
  new Request(`${API}/v1/allowance`, {
    method: "POST",
    headers: { "CF-Connecting-IP": "203.0.113.7" },
  });

/** Issues an allowance the way a page does after Turnstile. */
const issue = async (
  fx: Fixture,
  body?: AllowanceRequestBody,
  request: Request = allowanceRequest(),
) =>
  await handleAllowance(
    fx.env,
    fx.db,
    request,
    { turnstileToken: "turnstile", ...body },
    { nowMs: now, turnstileVerifier: async () => ({ ok: true }) },
  );

const sessionFor = async (browserId: string) =>
  await signHs256Jwt<SessionJwtPayload>(secret, {
    typ: "session_v2",
    tgId: student.id,
    tgName: student.name,
    browserId,
    iat: issuedAt,
    exp: issuedAt + 3600,
  });

const claimsOf = (token: string): CaptchaAllowanceJwtPayload => {
  const decoded = decodeJwtUnverified<CaptchaAllowanceJwtPayload>(token);
  if (decoded === null) {
    throw new Error(`Undecodable token: ${token}`);
  }
  return decoded.payload;
};

/** The same signature over a payload it was not made for. */
const tamperedPayload = (token: string): string => {
  const [header = "", payload = "", signature = ""] = token.split(".", 3);
  const claims = JSON.parse(new TextDecoder().decode(base64UrlToBytes(payload))) as object;
  const forged = bytesToBase64Url(
    new TextEncoder().encode(JSON.stringify({ ...claims, extra: 1 })),
  );
  return `${header}.${forged}.${signature}`;
};

const browserIdOf = async (fx: Fixture, issued: AllowanceResult): Promise<string> => {
  const browser = await resolveBrowserToken(
    fx.env.BROWSER_TOKEN_SECRET,
    String(issued.body.browserToken),
  );
  if (browser.status !== "ok") {
    throw new Error("Missing browser token");
  }
  return browser.browserId;
};

type Frame = Record<string, unknown>;

const send = async (fx: Fixture, frame: Frame, ip = "203.0.113.7") => {
  const request = new Request(`${API}/v1/messages`, {
    method: "POST",
    headers: { "CF-Connecting-IP": ip, "Content-Type": "application/json" },
    body: JSON.stringify({
      type: "send",
      course: "",
      docId: "",
      text: "Сколько будет два плюс два?",
      clientRequestId: crypto.randomUUID(),
      ...frame,
    }),
  });
  return await postMessage(fx.env, fx.db, request);
};

/** The frame of a current page: it always states its session, here a guest's. */
const frameOf = (issued: AllowanceResult, extra?: Frame): Frame => ({
  allowanceToken: issued.body.allowanceToken,
  browserToken: issued.body.browserToken,
  sessionToken: null,
  ...extra,
});

const errorOf = async (response: Response): Promise<unknown> => await response.json();

/** What the Worker answers to a request that carries this Cookie header. */
const cookieHeader = (cookie: string) =>
  readAllowanceCookie(new Request(API, { headers: { Cookie: cookie } }));

/** The account tier the database holds for the student, or none. */
const studentTier = (shim: SqliteD1Shim, tier: null | string) => {
  shim.sqlite.run("DELETE FROM telegram_account_tiers");
  if (tier !== null) {
    shim.sqlite
      .query("INSERT INTO telegram_account_tiers(telegram_id,tier,added_at) VALUES (?, ?, ?)")
      .run(student.id, tier, now);
  }
};

const questionLimit = (shim: SqliteD1Shim, limit: number) => {
  shim.sqlite
    .query(
      "UPDATE service_config SET value_json = json_set(value_json, '$.maxQuestionChars', ?) WHERE key = 'policy'",
    )
    .run(limit);
};

/** Closes the runs left open by the accepting stub, so the same identity may ask again. */
const finishRuns = async (fx: Fixture) => {
  const running = await fx.db.all<{ id: string }>(
    fx.db.prepare("SELECT id FROM usage_runs WHERE status = 'running'"),
  );
  for (const { id } of running.results) {
    await finalizeRunAtomic(fx.db, {
      runId: id,
      nowMs: now + 1000,
      finalStatus: "done",
      messageStatus: "done",
      actualCostMicros: 0,
      isCostUncertain: false,
      contentTex: "Четыре.",
    });
  }
};

const runs = (fx: Fixture) =>
  fx.shim.sqlite
    .query(
      "SELECT tier, telegram_id, owner_key, ip_address, fingerprint, browser_id FROM usage_runs",
    )
    .get() as null | Record<string, null | number | string>;
const threads = (fx: Fixture) =>
  fx.shim.sqlite.query("SELECT telegram_id, browser_id FROM chat_threads").get();

/** The cookie for a placeholder token, as the Worker would set it for `url`. */
const cookieFor = (maxAgeSec: number, url: string): string =>
  allowanceCookie("t", maxAgeSec, new Request(url));

/** The allowance URL as a local `wrangler dev` serves it: plain HTTP, another host and port. */
const plainHttp = (host: string) => {
  const url = new URL(`${API}/v1/allowance`);
  url.protocol = "http:";
  url.host = host;
  return url.href;
};
const loopback = ["localhost:8787", "127.0.0.1:8787", "[::1]:8787"].map((host) => plainHttp(host));
const plainHttpElsewhere = [
  "hse-api.nalinor.dev",
  "hse-preview.nalinor.dev",
  "192.168.1.5:8787",
].map((host) => plainHttp(host));

describe("captcha allowance", () => {
  test("issues a 30-minute proof of Turnstile that names the browser and nothing else", async () => {
    const fx = fixture();
    const issued = await issue(fx, { fingerprint: " fp-visitor-id " });
    expect(issued.status).toBe(200);
    const browserId = await browserIdOf(fx, issued);
    const token = String(issued.body.allowanceToken);
    expect(claimsOf(token)).toEqual({
      typ: "captcha_allowance",
      browserId,
      fp: "fp-visitor-id",
      iat: issuedAt,
      exp: expiresAt,
    });
    expect(issued.body.allowanceExpiresAt).toBe(now + 1_800_000);
    for (const claim of ["tgId", "tgName", "tier", "ip", "maxQuestionChars", "sid"]) {
      expect(claimsOf(token)).not.toHaveProperty(claim);
    }
    expect(await verifyCaptchaAllowance(fx.env, token, now)).toEqual({ browserId });
    const anonymous = await issue(fx);
    expect(claimsOf(String(anonymous.body.allowanceToken))).not.toHaveProperty("fp");
  });

  test("the response for the site is unchanged: account, limit and quota state come from the database", async () => {
    const fx = fixture();
    studentTier(fx.shim, "student");
    const browser = await mintBrowserToken(secret);
    const sessionToken = await sessionFor(browser.browserId);
    const signedIn = await issue(fx, { browserToken: browser.browserToken, sessionToken });
    expect(signedIn.body).toMatchObject({
      browserToken: browser.browserToken,
      allowanceExpiresAt: now + 1_800_000,
      maxQuestionChars: 2000,
      tier: "student",
      user: student,
      block: null,
      degraded: { active: false },
    });
    studentTier(fx.shim, null);
    const demoted = await issue(fx, { browserToken: browser.browserToken, sessionToken });
    expect(demoted.body).toMatchObject({ tier: "default", user: student });
    // The session of one browser does not follow its token to another browser's allowance.
    expect((await issue(fx)).body).toMatchObject({ tier: "guest", user: null });
    const unverifiable = await issue(fx, { sessionToken: "not-a-session" });
    expect(unverifiable.body).toMatchObject({ tier: "guest", user: null });
  });

  test("every response plants the relay cookie: first-party, HttpOnly, scoped to the relay path", async () => {
    const fx = fixture();
    const issued = await issue(fx);
    const browserId = await browserIdOf(fx, issued);
    const token = String(issued.body.allowanceToken);
    const cookie = issued.headers?.get("Set-Cookie");
    expect(cookie).toBe(
      `hse_allowance=${token}; HttpOnly; Secure; SameSite=Lax; Path=/v1/ejudge/ws; Max-Age=1800`,
    );
    expect(cookie).toBe(allowanceCookie(token, 1800, allowanceRequest()));
    // The browser itself attaches it to the relay upgrade; the URL carries no token.
    // The relay's route; a WebSocket upgrade is an HTTP request to the Worker.
    const upgrade = new Request(`${API}/v1/ejudge/ws/contest.solutions:443`);
    const withCookie = new Request(upgrade, {
      headers: { Cookie: `theme=dark; ${ALLOWANCE_COOKIE_NAME}=${token}; other=1` },
    });
    const attached = readAllowanceCookie(withCookie);
    expect(attached).toBe(token);
    expect(await verifyCaptchaAllowance(fx.env, attached)).toEqual({ browserId });
    const empty = new Request(`${API}/v1/messages`, {
      headers: { Cookie: `other=1; ${ALLOWANCE_COOKIE_NAME}=` },
    });
    expect(readAllowanceCookie(empty)).toBeNull();
  });

  test("the cookie drops Secure only for plain HTTP on loopback", async () => {
    expect(cookieFor(1800, `${API}/v1/allowance`)).toBe(
      `hse_allowance=t; HttpOnly; Secure; SameSite=Lax; Path=${ALLOWANCE_COOKIE_PATH}; Max-Age=1800`,
    );
    for (const url of loopback) {
      expect(cookieFor(90, url)).toBe(
        `hse_allowance=t; HttpOnly; SameSite=Lax; Path=${ALLOWANCE_COOKIE_PATH}; Max-Age=90`,
      );
    }
    // Production and preview never lose the flag because a request arrived without TLS.
    for (const url of plainHttpElsewhere) {
      expect(cookieFor(90, url)).toContain("; Secure; SameSite=Lax;");
    }
    const local = await issue(fixture(), undefined, new Request(loopback[0] ?? ""));
    expect(local.headers?.get("Set-Cookie")).not.toContain("Secure");
  });

  test("readAllowanceCookie finds only the relay's cookie", () => {
    expect(cookieHeader("browser_token=abc; session=1; hse_allowance_extra=1")).toBeNull();
    expect(cookieHeader("hse_allowance=")).toBeNull();
    expect(cookieHeader("hse_allowance=a.b.c")).toBe("a.b.c");
    expect(cookieHeader("x=1; hse_allowance=a.b.c ; y=2")).toBe("a.b.c");
    expect(cookieHeader("hse_allowance=a.b.c=def")).toBe("a.b.c=def");
  });

  test("the relay's check accepts only a genuine captcha_allowance", async () => {
    const { env } = fixture();
    const browser = await mintBrowserToken(secret);
    const base = { browserId: browser.browserId, iat: issuedAt, exp: expiresAt };
    const genuine = await signHs256Jwt(secret, { ...base, typ: "captcha_allowance" });
    expect(await verifyCaptchaAllowance(env, genuine, now)).toEqual({
      browserId: browser.browserId,
    });
    expect(await verifyCaptchaAllowance(env, genuine, now + 1_799_999)).toEqual({
      browserId: browser.browserId,
    });
    const rejected = [
      // The two types issued before the captcha allowance, and a session token.
      await signHs256Jwt(secret, { ...base, typ: "allowance", tier: "guest", ip: "", fp: "" }),
      await signHs256Jwt(secret, {
        ...base,
        typ: "account_allowance_v2",
        tgId: student.id,
        tgName: student.name,
        tier: "student",
        ip: "",
        fp: "",
      }),
      await signHs256Jwt(secret, {
        ...base,
        typ: "session_v2",
        tgId: student.id,
        tgName: student.name,
      }),
      // Forged, re-spelled or future `typ` values.
      await signHs256Jwt(secret, { ...base, typ: "Captcha_Allowance" }),
      await signHs256Jwt(secret, { ...base, typ: "captcha_allowance_v9" }),
      await signHs256Jwt(secret, { ...base, typ: undefined }),
      // Another key, a replaced signature or payload, a missing claim, an unusable browser.
      await signHs256Jwt("another-secret", { ...base, typ: "captcha_allowance" }),
      `${genuine.slice(0, genuine.lastIndexOf("."))}.${"A".repeat(43)}`,
      tamperedPayload(genuine),
      await signHs256Jwt(secret, {
        typ: "captcha_allowance",
        browserId: browser.browserId,
        iat: issuedAt,
      }),
      await signHs256Jwt(secret, { ...base, typ: "captcha_allowance", iat: undefined }),
      await signHs256Jwt(secret, { ...base, typ: "captcha_allowance", exp: issuedAt }),
      await signHs256Jwt(secret, { ...base, typ: "captcha_allowance", exp: "later" }),
      await signHs256Jwt(secret, { ...base, typ: "captcha_allowance", browserId: "" }),
      await signHs256Jwt(secret, { ...base, typ: "captcha_allowance", browserId: 42 }),
    ];
    for (const token of rejected) {
      expect(await verifyCaptchaAllowance(env, token, now)).toBeNull();
    }
    const malformed = [null, undefined, "", "not-a-jwt", genuine.slice(0, 40)];
    for (const token of malformed) {
      expect(await verifyCaptchaAllowance(env, token, now)).toBeNull();
    }
  });

  test("the chat still accepts legacy allowances with the meaning they were issued with", async () => {
    const fx = fixture();
    studentTier(fx.shim, "student");
    const browser = await mintBrowserToken(secret);
    const common = { browserId: browser.browserId, ip: "", iat: issuedAt, exp: expiresAt };
    const legacyGuest = {
      ...common,
      typ: "allowance",
      tier: "guest",
      fp: "fp-guest",
      maxQuestionChars: 1500,
    };
    const legacyAccount = {
      ...common,
      typ: "account_allowance_v2",
      tgId: student.id,
      tgName: student.name,
      tier: "student",
      fp: "",
    };
    const guestToken = await signHs256Jwt(secret, legacyGuest);
    const guestView = await verifyAllowanceToken(fx.env, fx.db, guestToken, browser.browserId, now);
    expect(guestView).toEqual({
      browserId: browser.browserId,
      fingerprint: "fp-guest",
      legacy: { maxQuestionChars: 1500, telegramId: null, tier: "guest" },
    });
    const accountToken = await signHs256Jwt(secret, legacyAccount);
    expect(await verifyAllowanceToken(fx.env, fx.db, accountToken, browser.browserId, now)).toEqual(
      {
        browserId: browser.browserId,
        fingerprint: "",
        legacy: { maxQuestionChars: null, telegramId: student.id, tier: "student" },
      },
    );
    studentTier(fx.shim, null);
    const demoted = await verifyAllowanceToken(fx.env, fx.db, accountToken, browser.browserId, now);
    expect(demoted?.legacy?.tier).toBe("default");
    const current = await issue(fx, { browserToken: browser.browserToken });
    const currentToken = String(current.body.allowanceToken);
    expect(await verifyAllowanceToken(fx.env, fx.db, currentToken, browser.browserId, now)).toEqual(
      {
        browserId: browser.browserId,
        fingerprint: "",
        legacy: null,
      },
    );
    const invalidGuestChanges = [
      { sid: "revocable" },
      { tgId: student.id },
      { tgName: student.name },
      { tier: "student" },
      { maxQuestionChars: 0 },
      { maxQuestionChars: 1.5 },
      { maxQuestionChars: "100" },
      { maxQuestionChars: 50_000 },
      { exp: undefined },
      { exp: issuedAt },
    ];
    for (const change of invalidGuestChanges) {
      const token = await signHs256Jwt(secret, { ...legacyGuest, ...change });
      expect(await verifyAllowanceToken(fx.env, fx.db, token, browser.browserId, now)).toBeNull();
    }
    for (const change of [{ tgId: 0 }, { tgId: "777123" }, { typ: "account_allowance_v3" }]) {
      const token = await signHs256Jwt(secret, { ...legacyAccount, ...change });
      expect(await verifyAllowanceToken(fx.env, fx.db, token, browser.browserId, now)).toBeNull();
    }
    expect(
      await verifyAllowanceToken(fx.env, fx.db, accountToken, "another-browser", now),
    ).toBeNull();
    // A legacy token expires on its own; after that only the current type is accepted.
    const later = now + 1_800_000;
    expect(
      await verifyAllowanceToken(fx.env, fx.db, accountToken, browser.browserId, later),
    ).toBeNull();
  });
});

describe("chat with the captcha allowance", () => {
  test("a guest chats with the allowance alone and is counted by the fingerprint it carries", async () => {
    const fx = fixture();
    const issued = await issue(fx, { fingerprint: "fp-guest-1" });
    const browserId = await browserIdOf(fx, issued);
    expect((await send(fx, frameOf(issued), "2001:db8:abcd:12::42")).status).toBe(200);
    expect(runs(fx)).toMatchObject({
      tier: "guest",
      telegram_id: null,
      owner_key: `br:${browserId}`,
      ip_address: "2001:0db8:abcd:0012::/64",
      fingerprint: "fp-guest-1",
      browser_id: browserId,
    });
    expect(threads(fx)).toEqual({ telegram_id: null, browser_id: browserId });
  });

  test("a signed-in chat reads its account from the session on every request, never from the allowance", async () => {
    const fx = fixture();
    studentTier(fx.shim, "student");
    const browser = await mintBrowserToken(secret);
    const sessionToken = await sessionFor(browser.browserId);
    const issued = await issue(fx, { browserToken: browser.browserToken, sessionToken });
    const token = String(issued.body.allowanceToken);
    expect(claimsOf(token)).not.toHaveProperty("tgId");
    expect((await send(fx, frameOf(issued, { sessionToken }))).status).toBe(200);
    expect(runs(fx)).toMatchObject({
      tier: "student",
      telegram_id: student.id,
      owner_key: `tg:${student.id}`,
    });
    expect(threads(fx)).toEqual({ telegram_id: student.id, browser_id: null });
    // A manual tier change reaches the very next request through the same allowance.
    studentTier(fx.shim, null);
    await finishRuns(fx);
    expect((await send(fx, frameOf(issued, { sessionToken }))).status).toBe(200);
    const tiers = fx.shim.sqlite
      .query<Record<string, string>, []>("SELECT tier FROM usage_runs ORDER BY created_at")
      .all();
    expect(tiers).toEqual([{ tier: "student" }, { tier: "default" }]);
  });

  test("one allowance belongs to a guest without a session and never to another browser's session", async () => {
    const fx = fixture();
    studentTier(fx.shim, "student");
    const issued = await issue(fx);
    const browserId = await browserIdOf(fx, issued);
    expect((await send(fx, frameOf(issued))).status).toBe(200);
    expect(runs(fx)).toMatchObject({ tier: "guest", telegram_id: null });
    await finishRuns(fx);
    const otherBrowser = await mintBrowserToken(secret);
    const expired = {
      typ: "session_v2",
      tgId: student.id,
      tgName: student.name,
      browserId,
      iat: 0,
      exp: 1,
    };
    for (const sessionToken of [
      await sessionFor(otherBrowser.browserId),
      "not-a-session",
      await signHs256Jwt(secret, expired),
    ]) {
      const response = await send(fx, frameOf(issued, { sessionToken }));
      expect(response.status).toBe(401);
      expect(await errorOf(response)).toMatchObject({ type: "error", code: "session_expired" });
    }
    expect(fx.shim.sqlite.query("SELECT COUNT(*) AS n FROM usage_runs").get()).toEqual({ n: 1 });
  });

  test("a frame without a session field is an old page and is told to reload, not chatted as a guest", async () => {
    const fx = fixture();
    studentTier(fx.shim, "student");
    const browser = await mintBrowserToken(secret);
    // The page renewed its token after the deploy but predates sending the session.
    const sessionToken = await sessionFor(browser.browserId);
    const issued = await issue(fx, { browserToken: browser.browserToken, sessionToken });
    expect(issued.body).toMatchObject({ tier: "student", user: student });
    const { sessionToken: _session, ...oldPage } = frameOf(issued);
    expect(oldPage).not.toHaveProperty("sessionToken");
    const response = await send(fx, oldPage);
    expect(response.status).toBe(400);
    const error = await errorOf(response);
    expect(error).toMatchObject({ type: "error", code: "client_update_required" });
    expect(JSON.stringify(error)).toContain("Обнови страницу");
    expect(fx.shim.sqlite.query("SELECT COUNT(*) AS n FROM usage_runs").get()).toEqual({ n: 0 });
    expect(fx.shim.sqlite.query("SELECT COUNT(*) AS n FROM chat_threads").get()).toEqual({ n: 0 });
  });

  test("a legacy account allowance still opens the account's chat for a page that has not reloaded", async () => {
    const fx = fixture();
    studentTier(fx.shim, "student");
    const browser = await mintBrowserToken(secret);
    const legacy = await signHs256Jwt(secret, {
      typ: "account_allowance_v2",
      tgId: student.id,
      tgName: student.name,
      tier: "student",
      browserId: browser.browserId,
      ip: "",
      fp: "",
      maxQuestionChars: 2000,
      iat: issuedAt,
      exp: expiresAt,
    });
    const frame = { allowanceToken: legacy, browserToken: browser.browserToken };
    expect((await send(fx, frame)).status).toBe(200);
    expect(runs(fx)).toMatchObject({ tier: "student", telegram_id: student.id });
  });

  test("without an allowance or a browser token the chat refuses as before", async () => {
    const fx = fixture();
    const issued = await issue(fx);
    const token = String(issued.body.allowanceToken);
    const browserId = await browserIdOf(fx, issued);
    const sessionToken = await signHs256Jwt(secret, {
      typ: "session_v2",
      tgId: student.id,
      tgName: student.name,
      browserId,
      iat: issuedAt,
      exp: expiresAt,
    });
    const foreignBrowser = await mintBrowserToken("another-secret");
    const refused: [Frame, string][] = [
      [{ allowanceToken: "missing" }, "allowance_expired"],
      [{ allowanceToken: sessionToken }, "allowance_expired"],
      [{ allowanceToken: tamperedPayload(token) }, "allowance_expired"],
      [{ browserToken: "missing" }, "browser_token_required"],
      [{ browserToken: foreignBrowser.browserToken }, "browser_token_required"],
    ];
    for (const [change, code] of refused) {
      const response = await send(fx, frameOf(issued, change));
      expect(response.status).toBe(401);
      expect(await errorOf(response)).toMatchObject({ type: "error", code });
    }
    expect(fx.shim.sqlite.query("SELECT COUNT(*) AS n FROM usage_runs").get()).toEqual({ n: 0 });
    // No Turnstile, no allowance and no cookie.
    const noTurnstile = await handleAllowance(
      fx.env,
      fx.db,
      allowanceRequest(),
      { turnstileToken: "bad" },
      {
        nowMs: now,
        turnstileVerifier: async () => ({ ok: false, reason: "invalid-input-response" }),
      },
    );
    expect(noTurnstile.status).toBe(403);
    expect(noTurnstile.body).toEqual({
      code: "turnstile_failed",
      message: "Turnstile verification failed",
      reason: "invalid-input-response",
    });
    expect(noTurnstile.headers).toBeUndefined();
  });

  test("the question limit is the policy's when the question arrives; a legacy allowance keeps its own", async () => {
    const fx = fixture();
    questionLimit(fx.shim, 17);
    const issued = await issue(fx);
    expect(issued.body.maxQuestionChars).toBe(17);
    const twenty = "ы".repeat(20);
    const tooLong = await send(fx, frameOf(issued, { text: twenty }));
    expect(await errorOf(tooLong)).toMatchObject({
      code: "question_too_long",
      message: "Сократи вопрос до 17 символов.",
    });
    questionLimit(fx.shim, 100);
    // The same allowance: the limit in force now applies.
    expect((await send(fx, frameOf(issued, { text: twenty }))).status).toBe(200);
    await finishRuns(fx);
    const browser = await mintBrowserToken(secret);
    const legacy = await signHs256Jwt(secret, {
      typ: "allowance",
      tier: "guest",
      browserId: browser.browserId,
      ip: "",
      fp: "",
      maxQuestionChars: 2000,
      iat: issuedAt,
      exp: expiresAt,
    });
    questionLimit(fx.shim, 17);
    const frame = { allowanceToken: legacy, browserToken: browser.browserToken, text: twenty };
    expect((await send(fx, frame)).status).toBe(200);
  });
});
