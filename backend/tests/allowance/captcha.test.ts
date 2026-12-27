import { afterAll, beforeAll, describe, expect, setSystemTime, test } from "bun:test";

import type { CaptchaAllowanceJwtPayload, Env, SessionJwtPayload } from "../../src/types";

import { MINIMUMS } from "../../scripts/admin-policy";
import { verifyCaptchaAllowance } from "../../src/allowance/captcha";
import {
  ALLOWANCE_COOKIE_NAME,
  ALLOWANCE_COOKIE_PATH,
  allowanceCookie,
  readAllowanceCookie,
} from "../../src/allowance/cookie";
import {
  type AllowanceOptions,
  type AllowanceRequestBody,
  type AllowanceResult,
  handleAllowance,
} from "../../src/allowance/legacy";
import {
  resolveBrowserToken,
  type TurnstileVerifyResult,
  verifyTurnstileToken,
} from "../../src/auth/session";
import { postMessage } from "../../src/chat/send-route";
import {
  base64UrlToBytes,
  bytesToBase64Url,
  decodeJwtUnverified,
  mintBrowserToken,
  signHs256Jwt,
} from "../../src/crypto";
import { TrackedD1 } from "../../src/db";
import { defined } from "../../src/defined";
import { normalizeIpAddress } from "../../src/http/ip-address";
import { didFinalizeRunAtomically } from "../../src/quotas/finalize";
import { answering } from "../support/async";
import { SqliteD1Shim } from "../support/d1";
import { makeTestEnv } from "../support/env";
import { fakeRateLimits } from "../support/rate-limit";

/**
Every token is issued, sent and verified on one frozen clock. The handlers read `Date.now()` unless
they are given a time, so a fixed date on one side and the machine's clock on the other would turn
the suite into a time bomb: the tokens expire once the wall clock passes them.
*/
const now = 1_700_000_000_000;
beforeAll(() => {
  setSystemTime(now);
});
afterAll(() => {
  setSystemTime();
});

const secret = "test-captcha-allowance-secret-32-bytes";
const issuedAt = now / 1000;
const expiresAt = issuedAt + 1800;
const student = { id: 777_123, name: "Иван Студент" };
const API = "https://hse-api.nalinor.dev";

type Fixture = { db: TrackedD1; env: Env; shim: SqliteD1Shim };
type TurnstileVerifier = NonNullable<AllowanceOptions["turnstileVerifier"]>;

/*
The fakes below are synchronous and return an already settled promise: `require-await` refuses an
`async` function without an `await`, and `promise-function-async` refuses a synchronous function that
returns a promise. Each is defined once, with the latter rule set aside on its line.
*/
// eslint-disable-next-line @typescript-eslint/promise-function-async -- a synchronous fake: it returns an already settled promise
const emptyStream = (): Promise<ReadableStream<Uint8Array>> =>
  Promise.resolve(new ReadableStream<Uint8Array>());

/** A Turnstile verifier with a fixed answer. */
function turnstileAnswer(result: TurnstileVerifyResult): TurnstileVerifier {
  // eslint-disable-next-line @typescript-eslint/promise-function-async -- a synchronous fake: it returns an already settled promise
  return () => Promise.resolve(result);
}

/** A Worker whose chat runner accepts a run and returns an empty stream. */
function fixture(): Fixture {
  const shim = new SqliteD1Shim();
  const env = {
    DB: shim.asD1(),
    CHAT_RUNNER: {
      idFromName: (runId: string) => runId,
      get: () => ({ startMessage: emptyStream }),
    },
    ALLOWED_ORIGINS: "https://hse.nalinor.dev",
    TURNSTILE_EXPECTED_HOSTNAMES: "hse.nalinor.dev",
    TELEGRAM_JWKS_URL: "https://oauth.telegram.org/.well-known/jwks.json",
    TELEGRAM_ISSUER: "https://oauth.telegram.org",
    ALLOWANCE_JWT_SECRET: secret,
    BROWSER_TOKEN_SECRET: secret,
    TURNSTILE_SECRET_KEY: "test_turnstile_secret",
    TELEGRAM_BOT_TOKEN: "123456:test_bot_token",
    TELEGRAM_CLIENT_ID: "123456",
    OPENAI_API_KEY: "test_openai_key",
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
    { body: { turnstileToken: "turnstile", ...body }, db: fx.db, env: fx.env, request },
    { nowMs: now, turnstileVerifier: turnstileAnswer({ ok: true }) },
  );

const sessionFor = async (browserId: string) =>
  await signHs256Jwt(secret, {
    typ: "session_v2",
    tgId: student.id,
    tgName: student.name,
    browserId,
    iat: issuedAt,
    exp: issuedAt + 3600,
  } satisfies SessionJwtPayload);

const claimsOf = (token: string): CaptchaAllowanceJwtPayload => {
  const decoded = decodeJwtUnverified(token);
  if (decoded === null) {
    throw new Error(`Undecodable token: ${token}`);
  }
  return decoded.payload as CaptchaAllowanceJwtPayload;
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
  return await postMessage(fx.env, { db: fx.db, defer: () => undefined }, request);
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
    await didFinalizeRunAtomically(fx.db, {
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
      fingerprint: "fp-visitor-id",
      iat: issuedAt,
      exp: expiresAt,
    });
    expect(issued.body).toEqual({
      allowanceExpiresAt: now + 1_800_000,
      allowanceToken: token,
      browserToken: expect.any(String),
      maxQuestionChars: expect.any(Number),
      tier: "guest",
      user: null,
    });
    for (const claim of ["tgId", "tgName", "tier", "ip", "maxQuestionChars", "sid"]) {
      expect(claimsOf(token)).not.toHaveProperty(claim);
    }
    expect(await verifyCaptchaAllowance(fx.env, token, now)).toEqual({
      browserId,
      fingerprint: "fp-visitor-id",
    });
    const anonymous = await issue(fx);
    expect(claimsOf(String(anonymous.body.allowanceToken))).not.toHaveProperty("fingerprint");
  });

  test("keeps the guest fingerprint on an unexpired allowance issued before the claim rename", async () => {
    const { env } = fixture();
    const browserId = (await mintBrowserToken(env.BROWSER_TOKEN_SECRET)).browserId;
    const token = await signHs256Jwt(secret, {
      typ: "captcha_allowance",
      browserId,
      fp: "existing-fingerprint",
      iat: issuedAt,
      exp: expiresAt,
    });

    expect(await verifyCaptchaAllowance(env, token, now)).toEqual({
      browserId,
      fingerprint: "existing-fingerprint",
    });
  });

  test("ignores the retired TTL even when issuing a legacy guest allowance", async () => {
    const fx = fixture();
    fx.shim.sqlite.run(
      "UPDATE service_config SET value_json = json_set(value_json, '$.allowanceTtlMs', 120000) WHERE key = 'policy'",
    );
    const issued = await issue(fx);
    expect(issued.status).toBe(200);
    expect(fx.db.telemetry.snapshot()).toMatchObject({ sql_statements: 1, rows_written: 0 });
    expect(issued.body.allowanceExpiresAt).toBe(now + 1_800_000);
    expect(issued.headers?.get("Set-Cookie")).toEndWith("Max-Age=1800");
    expect(issued.body).not.toHaveProperty("block");
    expect(issued.body).not.toHaveProperty("degraded");
  });

  test("the response uses the current account tier and question limit", async () => {
    const fx = fixture();
    studentTier(fx.shim, "student");
    const browser = await mintBrowserToken(secret);
    const sessionToken = await sessionFor(browser.browserId);
    const signedIn = await issue(fx, { browserToken: browser.browserToken, sessionToken });
    expect(fx.db.telemetry.snapshot()).toMatchObject({ sql_statements: 2, rows_written: 0 });
    expect(signedIn.body).toMatchObject({
      browserToken: browser.browserToken,
      allowanceExpiresAt: now + 1_800_000,
      maxQuestionChars: 2000,
      tier: "student",
      user: student,
    });
    studentTier(fx.shim, null);
    const demoted = await issue(fx, { browserToken: browser.browserToken, sessionToken });
    expect(demoted.body).toMatchObject({ tier: "default", user: student });
    // The session of one browser does not follow its token to another browser's allowance.
    expect((await issue(fx)).body).toMatchObject({ tier: "guest", user: null });
    const unverifiable = await issue(fx, { sessionToken: "not-a-session" });
    expect(unverifiable.body).toMatchObject({ tier: "guest", user: null });
  });

  test("an issued allowance plants the relay cookie: first-party, HttpOnly, scoped to the relay path", async () => {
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
    expect(await verifyCaptchaAllowance(fx.env, attached)).toEqual({
      browserId,
      fingerprint: "",
    });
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

  test("an allowance is verified by its signature, its lifetime and its current typ, nothing else", async () => {
    const { env } = fixture();
    const browser = await mintBrowserToken(secret);
    const base = { browserId: browser.browserId, iat: issuedAt, exp: expiresAt };
    const genuine = await signHs256Jwt(secret, { ...base, typ: "captcha_allowance" });
    expect(await verifyCaptchaAllowance(env, genuine, now)).toEqual({
      browserId: browser.browserId,
      fingerprint: "",
    });
    expect(await verifyCaptchaAllowance(env, genuine, now + 1_799_999)).toEqual({
      browserId: browser.browserId,
      fingerprint: "",
    });
    const rejected = [
      // Another token of the same secret: the session of this very browser.
      await signHs256Jwt(secret, {
        ...base,
        typ: "session_v2",
        tgId: student.id,
        tgName: student.name,
      }),
      // Re-spelled, extended or missing `typ` values.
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
    // A lifetime over is over, whatever the token otherwise says.
    expect(await verifyCaptchaAllowance(env, genuine, expiresAt * 1000)).toBeNull();
  });
});

describe("chat with the captcha allowance", () => {
  test("a question needs the key of its own route only: a named connection is enough", async () => {
    const fx = fixture();
    delete fx.env.OPENAI_API_KEY;
    const issued = await issue(fx);
    const unconfigured = await send(fx, frameOf(issued));
    expect(await unconfigured.json()).toMatchObject({ code: "configuration_error" });
    fx.env.LLM_CONNECTIONS = JSON.stringify({
      claude: { protocol: "anthropic", baseUrl: "https://a.example", apiKey: "key" },
    });
    fx.shim.sqlite.run(
      "UPDATE service_config SET value_json = json_set(value_json, '$.buckets.low.connection', 'claude') WHERE key = 'policy'",
    );
    const accepted = await send(fx, frameOf(issued));
    expect(accepted.status).toBe(200);
  });

  test.each([
    ["a connection without a key", '{"claude":{"baseUrl":"https://a.example"}}'],
    ["an unknown connection", "{}"],
    ["broken connection JSON", "{"],
  ])("%s is a configuration error that admits nothing", async (_name, connections) => {
    const fx = fixture();
    fx.env.LLM_CONNECTIONS = connections;
    fx.shim.sqlite.run(
      "UPDATE service_config SET value_json = json_set(value_json, '$.buckets.low.connection', 'claude', '$.buckets.high.connection', 'claude') WHERE key = 'policy'",
    );
    const response = await send(fx, frameOf(await issue(fx)));
    expect(response.status).toBe(503);
    expect(await errorOf(response)).toMatchObject({ code: "configuration_error" });
    for (const table of ["usage_runs", "chat_messages"]) {
      expect(fx.shim.sqlite.query(`SELECT COUNT(*) AS n FROM ${table}`).get()).toEqual({ n: 0 });
    }
    expect(
      fx.shim.sqlite.query("SELECT global_reserved_micros AS n FROM budget_reserves").get(),
    ).toEqual({ n: 0 });
  });

  test("rate-limits the next question at admission even after a fresh allowance", async () => {
    const fx = fixture();
    fx.shim.sqlite.run(
      "UPDATE service_config SET value_json = json_set(value_json, '$.rateLimitPerMinute', 1) WHERE key = 'policy'",
    );
    const first = await issue(fx);
    expect((await send(fx, frameOf(first))).status).toBe(200);
    await finishRuns(fx);

    const refreshed = await issue(fx, { browserToken: String(first.body.browserToken) });
    expect(refreshed.status).toBe(200);
    const refused = await send(fx, frameOf(refreshed));
    expect(refused.status).toBe(429);
    expect(await errorOf(refused)).toMatchObject({
      type: "error",
      code: "rate_limited",
      block: { code: "rate_limited", retryAfterSec: 60 },
      retryAfterSec: 60,
    });
    expect(refused.headers.get("Retry-After")).toBe("60");
    expect(fx.shim.sqlite.query("SELECT COUNT(*) AS n FROM usage_runs").get()).toEqual({ n: 1 });
  });

  test("a guest chats with the allowance alone and is counted by the fingerprint it carries", async () => {
    const fx = fixture();
    const issued = await issue(fx, { fingerprint: "fp-guest-1" });
    const browserId = await browserIdOf(fx, issued);
    expect((await send(fx, frameOf(issued), "2001:db8:abcd:12::42")).status).toBe(200);
    expect(runs(fx)).toMatchObject({
      tier: "guest",
      telegram_id: null,
      owner_key: `br:${browserId}`,
      // eslint-disable-next-line sonarjs/no-hardcoded-ip -- the quota identity of a documentation-range address (RFC 3849), zero-padded as the Worker prints it
      ip_address: "2001:0db8:abcd:0012::/64",
      fingerprint: "fp-guest-1",
      browser_id: browserId,
    });
    expect(threads(fx)).toEqual({ telegram_id: null, browser_id: browserId });
  });

  test.each(["guest", "student"])(
    "the minimum body limit admits a signed %s question",
    async (tier) => {
      const fx = fixture();
      fx.shim.sqlite.run(
        "UPDATE service_config SET value_json = json_set(value_json, '$.maxBodyBytes', ?) WHERE key = 'policy'",
        [defined(MINIMUMS.maxBodyBytes)],
      );
      studentTier(fx.shim, "student");
      const issued = await issue(fx);
      const sessionToken =
        tier === "guest" ? null : await sessionFor(await browserIdOf(fx, issued));
      const frame = frameOf(issued, { sessionToken, text: "x", clientRequestId: "x" });
      expect((await send(fx, frame)).status).toBe(200);
      expect(runs(fx)).toMatchObject({ tier });
    },
  );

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

  test("another browser's allowance is refused like a missing one", async () => {
    const fx = fixture();
    const mine = await issue(fx);
    const other = await issue(fx);
    const borrowed = await send(fx, frameOf(mine, { allowanceToken: other.body.allowanceToken }));
    expect(borrowed.status).toBe(401);
    expect(await errorOf(borrowed)).toMatchObject({
      type: "error",
      code: "allowance_expired",
    });
    expect(fx.shim.sqlite.query("SELECT COUNT(*) AS n FROM usage_runs").get()).toEqual({ n: 0 });
  });

  test("a frame without a session field is an old page and is told why to reload, not chatted as a guest", async () => {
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
    // The page shows the message alone, so it names the cause and the status itself.
    expect(await errorOf(response)).toEqual({
      type: "error",
      code: "client_update_required",
      message:
        "Эта версия страницы использует старый протокол чата (HTTP 400). Скопируй вопрос и обнови страницу.",
    });
    expect(fx.shim.sqlite.query("SELECT COUNT(*) AS n FROM usage_runs").get()).toEqual({ n: 0 });
    expect(fx.shim.sqlite.query("SELECT COUNT(*) AS n FROM chat_threads").get()).toEqual({ n: 0 });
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
      {
        body: { turnstileToken: "bad" },
        db: fx.db,
        env: fx.env,
        request: allowanceRequest(),
      },
      {
        nowMs: now,
        turnstileVerifier: turnstileAnswer({ ok: false, reason: "invalid-input-response" }),
      },
    );
    expect(noTurnstile.status).toBe(403);
    expect(noTurnstile.body).toEqual({
      code: "turnstile_failed",
      message: "Проверка, что ты не робот, не прошла. Попробуй еще раз.",
      reason: "invalid-input-response",
    });
    expect(noTurnstile.headers).toBeUndefined();
  });

  test("the question limit is the policy's when the question arrives, and a refusal names it", async () => {
    const fx = fixture();
    const twenty = "ы".repeat(20);
    questionLimit(fx.shim, 17);
    const issued = await issue(fx);
    expect(issued.body.maxQuestionChars).toBe(17);
    const narrow = await send(fx, frameOf(issued, { text: twenty }));
    expect(await errorOf(narrow)).toEqual({
      type: "error",
      code: "question_too_long",
      message: "Сократи вопрос до 17 символов.",
      maxQuestionChars: 17,
    });
    // Raised while the same allowance stands: the limit in force now lets the question through.
    questionLimit(fx.shim, 100);
    expect((await send(fx, frameOf(issued, { text: twenty }))).status).toBe(200);
    await finishRuns(fx);
    // Lowered while an allowance that was issued under the wider limit stands: the refusal carries
    // the number in force, so the page can correct what it cached.
    const wide = await issue(fx);
    expect(wide.body.maxQuestionChars).toBe(100);
    questionLimit(fx.shim, 17);
    const lowered = await send(fx, frameOf(wide, { text: twenty }));
    expect(await errorOf(lowered)).toEqual({
      type: "error",
      code: "question_too_long",
      message: "Сократи вопрос до 17 символов.",
      maxQuestionChars: 17,
    });
  });
});

test.each([
  [{ success: true, hostname: "localhost" }, { ok: true }],
  [
    { success: true, hostname: "foreign.example" },
    { ok: false, reason: "unexpected_hostname:foreign.example" },
  ],
  [
    { success: false, "error-codes": ["invalid-input-response"] },
    { ok: false, reason: "invalid-input-response" },
  ],
] as const)(
  "Turnstile checks the verification result and hostname (%p)",
  async (body, expected) => {
    const env = makeTestEnv(new SqliteD1Shim().asD1());
    const verify = answering(() => Response.json(body)) as unknown as typeof fetch;
    expect(await verifyTurnstileToken(env, "local-challenge", "", verify)).toEqual(expected);
  },
);

test("Turnstile gets the visitor address, X-Forwarded-For decides nothing and the allowance stores no address", async () => {
  const shim = new SqliteD1Shim();
  const db = new TrackedD1(shim.asD1());
  const env = makeTestEnv(shim.asD1());
  const ip = "2001:db8:abcd:12::42";
  const seen: string[] = [];
  // eslint-disable-next-line @typescript-eslint/promise-function-async -- a synchronous fake: it returns an already settled promise
  const recordAddress = (_token: string, remoteIp: string): Promise<TurnstileVerifyResult> => {
    seen.push(remoteIp);
    return Promise.resolve({ ok: true });
  };
  const issueAllowance = async (headers: Record<string, string>) =>
    await handleAllowance(
      {
        body: { turnstileToken: "t" },
        db,
        env,
        request: new Request("https://example.org", { headers }),
      },
      { turnstileVerifier: recordAddress },
    );
  const response = await issueAllowance({ "CF-Connecting-IP": ip });
  expect(seen).toEqual([ip]);
  // Without the edge's header there is no address to pass on, whatever the client claims.
  await issueAllowance({ "X-Forwarded-For": "203.0.113.9" });
  expect(seen).toEqual([ip, ""]);
  const browser = await resolveBrowserToken(
    env.BROWSER_TOKEN_SECRET,
    String(response.body.browserToken),
  );
  if (browser.status !== "ok") {
    throw new Error("Missing browser");
  }
  // The allowance names that browser only and stores no address;
  // the chat quota identity of the visitor comes from each request's own address.
  expect(await verifyCaptchaAllowance(env, String(response.body.allowanceToken))).toEqual({
    browserId: browser.browserId,
    fingerprint: "",
  });
  // eslint-disable-next-line sonarjs/no-hardcoded-ip -- the expanded /64 of a documentation-range address
  expect(normalizeIpAddress(ip)).toBe("2001:0db8:abcd:0012::/64");
});
