import { expect, mock, spyOn, test } from "bun:test";

import type { Env } from "../../src/types";

import { mintBrowserToken, signHs256Jwt } from "../../src/crypto";
import { SqliteD1Shim } from "../support/d1";
import { makeTestEnv } from "../support/env";
import { fakeRateLimit } from "../support/rate-limit";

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
const origin = "https://hse.nalinor.dev";
const call = async (
  env: Env,
  path: string,
  init: { method?: string; body?: string; headers?: Record<string, string> } = {},
) =>
  await worker.fetch(
    new Request(`https://api.test/v1/${path}`, {
      ...init,
      headers: { Origin: origin, ...init.headers },
    }),
    env,
    {} as ExecutionContext,
  );

function offline() {
  const env = makeTestEnv({} as D1Database);
  Object.defineProperty(env, "DB", {
    get() {
      throw new Error("D1 must not be accessed");
    },
  });
  return env;
}

const credentials = async (env: Env) => {
  const { browserId, browserToken } = await mintBrowserToken(env.BROWSER_TOKEN_SECRET);
  const iat = Math.floor(Date.now() / 1000);
  const sessionToken = await signHs256Jwt(env.ALLOWANCE_JWT_SECRET, {
    typ: "session_v2",
    browserId,
    tgId: 42,
    tgName: "Иван",
    iat,
    exp: iat + 3600,
  });
  return { browserToken, sessionToken };
};

async function issue(env: Env, body: object) {
  const verifier = spyOn(globalThis, "fetch").mockResolvedValue(
    Response.json({ success: true, hostname: "hse.nalinor.dev" }),
  );
  try {
    return await call(env, "allowance", {
      method: "POST",
      body: JSON.stringify({ turnstileToken: "captcha", ...body }),
    });
  } finally {
    verifier.mockRestore();
  }
}

test.each([true, false])("opens the relay without D1, signed in: %s", async (signedIn) => {
  const env = offline();
  const response = await issue(env, {
    browserOnly: true,
    ...(signedIn && (await credentials(env))),
  });
  expect(response.status).toBe(200);
  const data = await response.json<{ allowanceToken: string }>();
  expect(Object.keys(data).toSorted((a, b) => a.localeCompare(b))).toEqual([
    "allowanceExpiresAt",
    "allowanceToken",
    "browserToken",
  ]);
  const cookie = response.headers.get("Set-Cookie")?.split(";", 1)[0] ?? "";
  expect(cookie).toBe(`hse_allowance=${data.allowanceToken}`);
  expect((await call(env, "ejudge/ws/", { headers: { Cookie: cookie } })).status).toBe(200);
});

test("serves old pages and verifies the browser and session before reading account hints", async () => {
  const shim = new SqliteD1Shim();
  const env = makeTestEnv(shim.asD1());
  shim.sqlite.run(
    "INSERT INTO telegram_account_tiers(telegram_id,tier,added_at) VALUES (42,'student',1)",
  );
  const owner = await credentials(env);
  const old = await issue(env, owner);
  const data = await old.json<{ allowanceToken: string }>();
  expect(data).toMatchObject({
    tier: "student",
    maxQuestionChars: 2000,
    user: { id: 42, name: "Иван" },
  });
  const headers = {
    "X-Browser-Token": owner.browserToken,
    "X-Session-Token": owner.sessionToken,
    "X-Allowance-Token": data.allowanceToken,
  };
  const account = await call(env, "account", { headers });
  expect(await account.json()).toMatchObject({
    tier: "student",
    maxQuestionChars: 2000,
    user: { id: 42, name: "Иван" },
  });
  const guest = await call(env, "account", {
    headers: { "X-Browser-Token": owner.browserToken, "X-Allowance-Token": data.allowanceToken },
  });
  expect(await guest.json()).toMatchObject({ tier: "guest", maxQuestionChars: 2000, user: null });
  const other = await credentials(env);
  for (const change of [
    { "X-Allowance-Token": "" },
    { "X-Browser-Token": other.browserToken },
    { "X-Session-Token": other.sessionToken },
  ]) {
    expect((await call(offline(), "account", { headers: { ...headers, ...change } })).status).toBe(
      401,
    );
  }
  const expired = await call(offline(), "account", {
    headers: { ...headers, "X-Session-Token": "invalid" },
  });
  expect(expired.status).toBe(401);
  expect(await expired.json()).toMatchObject({ code: "session_expired" });
  const limited = offline();
  limited.ALLOWANCE_RATE_LIMIT_PER_NETWORK = fakeRateLimit(0);
  const refused = await call(limited, "account", { headers });
  expect(refused.status).toBe(429);
  expect(refused.headers.get("Retry-After")).toBe("60");
});
