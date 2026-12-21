import { expect, spyOn, test } from "bun:test";

import { signHs256Jwt } from "../../src/crypto";
import { handleRelay } from "../../src/ejudge-relay/route";
import { fakeRateLimit } from "../support/rate-limit";

const browserId = "relay-browser";
const origin = "https://site.test";
const host = "contest.solutions:443";
const ip = "192.0.2.1";
const secret = "local-allowance";
const path = "https://worker.test/v1/ejudge/ws/";

async function allowance(): Promise<string> {
  const iat = Math.floor(Date.now() / 1000);
  return await signHs256Jwt(secret, { typ: "captcha_allowance", browserId, iat, exp: iat + 90 });
}

function environment() {
  return {
    ALLOWANCE_JWT_SECRET: secret,
    ALLOWED_ORIGINS: origin,
    EJUDGE_RELAY_TARGETS: host,
    RELAY_RATE_LIMIT_PER_BROWSER: fakeRateLimit(3),
    RELAY_RATE_LIMIT_PER_NETWORK: fakeRateLimit(2),
  };
}

async function expectRateLimitRefusal(response: Response): Promise<void> {
  expect(response.status).toBe(429);
  expect(response.headers.get("Retry-After")).toBe("60");
  expect(response.headers.has("Access-Control-Expose-Headers")).toBe(false);
  expect(await response.text()).toBe("");
}

test("upgrade, origin, cookie, both counters and target must pass before opening a socket", async () => {
  const env = environment();
  const token = await allowance();
  const headers = {
    origin,
    upgrade: "websocket",
    cookie: `hse_allowance=${token}`,
    "CF-Connecting-IP": ip,
  };
  const opened: SocketAddress[] = [];
  const send = async (target: string, values: Record<string, string>) =>
    await handleRelay(new Request(path + target, { headers: values }), env, (address) => {
      opened.push(address);
      return new Response();
    });
  const warnings = spyOn(console, "warn").mockImplementation(() => undefined);
  try {
    expect((await send(host, {})).status).toBe(400);
    expect((await send(host, { upgrade: "websocket" })).status).toBe(403);
    expect((await send(host, { ...headers, origin: "https://other.test" })).status).toBe(403);
    expect((await send(`${token}/${host}`, { origin, upgrade: "websocket" })).status).toBe(401);
    expect((await send(host, { ...headers, cookie: "hse_allowance=bad" })).status).toBe(401);
    expect(env.RELAY_RATE_LIMIT_PER_BROWSER.taken(browserId)).toBe(0);
    expect(env.RELAY_RATE_LIMIT_PER_NETWORK.taken(`v4:${ip}`)).toBe(0);
    expect((await send(`${token}/${host}`, headers)).status).toBe(403);
    expect(env.RELAY_RATE_LIMIT_PER_NETWORK.taken(`v4:${ip}`)).toBe(1);
    expect(opened).toHaveLength(0);
    expect((await send(host, headers)).status).toBe(200);
    const network = await send(host, headers);
    await expectRateLimitRefusal(network);
    expect(env.RELAY_RATE_LIMIT_PER_NETWORK.taken(`v4:${ip}`)).toBe(3);

    const browser = await send(host, headers);
    await expectRateLimitRefusal(browser);
    expect(env.RELAY_RATE_LIMIT_PER_BROWSER.taken(browserId)).toBe(4);
    expect(env.RELAY_RATE_LIMIT_PER_NETWORK.taken(`v4:${ip}`)).toBe(3);
    expect(opened).toEqual([{ hostname: "contest.solutions", port: 443 }]);
    expect(JSON.stringify(warnings.mock.calls)).not.toContain(token);
    expect(JSON.stringify(warnings.mock.calls)).not.toContain(ip);
  } finally {
    warnings.mockRestore();
  }
});

test("missing and unusable relay targets return service unavailable", async () => {
  const request = new Request(path + host, {
    headers: { origin, upgrade: "websocket", cookie: `hse_allowance=${await allowance()}` },
  });
  const warnings = spyOn(console, "warn").mockImplementation(() => undefined);
  const opened: SocketAddress[] = [];
  try {
    for (const targets of [undefined, " , ", "localhost:0, invalid hostname:443"]) {
      const env = { ...environment(), EJUDGE_RELAY_TARGETS: targets };
      const response = await handleRelay(request, env, (address) => {
        opened.push(address);
        return new Response();
      });
      expect(response.status).toBe(503);
      expect(await response.text()).toBe("");
    }
    expect(opened).toHaveLength(0);
    expect(warnings.mock.calls).toHaveLength(3);
    for (const [event] of warnings.mock.calls) {
      expect(JSON.parse(String(event))).toMatchObject({
        event: "ejudge_relay_refused",
        reason: "relay_unconfigured",
      });
    }
  } finally {
    warnings.mockRestore();
  }
});

test("cookie status is origin restricted, credentialed, uncached and reveals no token", async () => {
  const env = environment();
  const status = async (headers: Record<string, string>) =>
    await handleRelay(new Request(path, { headers }), env, () => {
      throw new Error("unexpected socket");
    });
  const cookie = `hse_allowance=${await allowance()}`;
  expect((await status({ cookie, origin: "https://other.test" })).status).toBe(403);
  expect((await status({ cookie })).status).toBe(403);
  for (const value of ["", "hse_allowance=invalid"]) {
    const missing = await status({ origin, cookie: value });
    expect(missing.status).toBe(401);
    expect(await missing.json()).toEqual({ code: "relay_allowance_required" });
    expect(missing.headers.get("Access-Control-Allow-Origin")).toBe(origin);
    expect(missing.headers.get("Access-Control-Allow-Credentials")).toBe("true");
    expect(missing.headers.get("Cache-Control")).toBe("no-store");
  }
  const valid = await status({ cookie, origin });
  expect(valid.status).toBe(200);
  expect(await valid.json()).toEqual({ ok: true });
  expect(env.RELAY_RATE_LIMIT_PER_BROWSER.taken(browserId)).toBe(0);
});
