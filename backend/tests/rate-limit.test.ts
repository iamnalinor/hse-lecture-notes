import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";

import type { TurnstileVerifyResult } from "../src/auth";
import type { Env } from "../src/types";

import { handleAllowance } from "../src/allowance-route";
import { TrackedD1 } from "../src/db";
import { clientIp, normalizeIpAddress } from "../src/ip-address";
import {
  consumeRateLimit,
  RATE_LIMIT_PERIOD_SEC,
  rateLimitHeaders,
} from "../src/rate-limit/limiter";
import { networkKey, UNKNOWN_NETWORK_KEY } from "../src/rate-limit/network-key";
import { checkWsLimits, type WsLimitVerdict } from "../src/rate-limit/ws-limits";
import { SqliteD1Shim } from "./d1-shim";
import { FAKE_LIMITS, type FakeRateLimit, fakeRateLimit, fakeRateLimits } from "./rate-limit-shim";

const API = "https://hse-api.nalinor.dev";

const requestWith = (headers: Record<string, string>) => new Request(API, { headers });

const allowanceRequest = (headers: Record<string, string>) =>
  new Request(`${API}/v1/allowance`, { method: "POST", headers });

/** The same address twice: as the edge reports it and with whatever the client claims. */
const fromAddress = (address: string, forwarded: string) =>
  allowanceRequest({ "CF-Connecting-IP": address, "X-Forwarded-For": forwarded });

type Fixture = { allowanceNet: FakeRateLimit; db: TrackedD1; env: Env };

/** A Worker environment whose allowance counter can be inspected. */
function allowanceFixture(): Fixture {
  const allowanceNet = fakeRateLimit(FAKE_LIMITS.RL_ALLOWANCE_NET);
  const env = {
    ALLOWANCE_JWT_SECRET: "test-rate-limit-secret",
    BROWSER_TOKEN_SECRET: "test-rate-limit-secret",
    TURNSTILE_SECRET_KEY: "turnstile-secret",
    TURNSTILE_EXPECTED_HOSTNAMES: "hse.nalinor.dev",
    ...fakeRateLimits(),
    RL_ALLOWANCE_NET: allowanceNet,
  } as unknown as Env;
  return { allowanceNet, db: new TrackedD1(new SqliteD1Shim().asD1()), env };
}

/** Counts how many times the Worker asked Turnstile to verify a token. */
const verifications = () => {
  let count = 0;
  return {
    get value(): number {
      return count;
    },
    record: async (): Promise<TurnstileVerifyResult> => {
      count += 1;
      return { ok: true };
    },
  };
};

const issue = async (fixture: Fixture, request: Request, seen: ReturnType<typeof verifications>) =>
  await handleAllowance(
    fixture.env,
    fixture.db,
    request,
    { turnstileToken: "turnstile" },
    { turnstileVerifier: seen.record },
  );

const relayLimits = () => ({
  RL_WS_BROWSER: fakeRateLimit(FAKE_LIMITS.RL_WS_BROWSER),
  RL_WS_NET: fakeRateLimit(FAKE_LIMITS.RL_WS_NET),
});

/** The `ratelimits` block of `wrangler.jsonc`, without its comments. */
function declaredLimits(): {
  name: string;
  namespace_id: string;
  simple: { limit: number; period: number };
}[] {
  const configPath = path.resolve(import.meta.dir, "../wrangler.jsonc");
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- the Worker config that lives next to this test
  const config = readFileSync(configPath, "utf8");
  const block = config.slice(config.indexOf('"ratelimits"'));
  const json = block
    .slice(block.indexOf("["), block.indexOf("]") + 1)
    .split("\n")
    .filter((line) => !/^\s*\/\//u.test(line))
    .join("\n");
  return JSON.parse(json) as ReturnType<typeof declaredLimits>;
}

describe("networkKey", () => {
  test.each([
    ["1.2.3.4", "v4:1.2.3.4"],
    [" 203.0.113.7 ", "v4:203.0.113.7"],
    ["::ffff:198.51.100.9", "v4:198.51.100.9"],
    ["::ffff:c633:6409", "v4:198.51.100.9"],
    ["0:0:0:0:0:ffff:198.51.100.9", "v4:198.51.100.9"],
    ["::FFFF:C633:6409", "v4:198.51.100.9"],
    ["2001:db8:abcd:12::42", "v6:2001:db8:abcd"],
    ["2001:0db8:abcd:0012:0000:0000:0000:0042", "v6:2001:db8:abcd"],
    ["2001:DB8:ABCD:12::42", "v6:2001:db8:abcd"],
    ["fe80::1%eth0", "v6:fe80:0:0"],
    ["::1", "v6:0:0:0"],
    ["::", "v6:0:0:0"],
  ])("groups %s as %s", (ip, key) => {
    expect(networkKey(ip)).toBe(key);
  });

  test.each([
    "01.2.3.4",
    "1.2.3.04",
    "256.1.1.1",
    "1.2.3",
    "1.2.3.4:443",
    "1.2.3.4%eth0",
    "::ffff:001.2.3.4",
    "::ffff:1.2.3.256",
    ":::",
    "2001:db8::1::2",
    "fe80::zz",
    "1:2:3:4:5:6:7:8:9",
    "1:2:3:4:5:6:7:8::",
    "[::1]",
    "%eth0",
    "garbage",
    "",
    " ".repeat(3),
  ])("gives %p no key of its own", (ip) => {
    expect(networkKey(ip)).toBe(UNKNOWN_NETWORK_KEY);
  });

  test("an address nobody can parse is limited together and never skipped", () => {
    expect(UNKNOWN_NETWORK_KEY).not.toBe("v4:0.0.0.0");
    expect(networkKey(null)).toBe(networkKey("garbage"));
  });
});

test("quota identity and limit keys agree on IPv4-mapped addresses", () => {
  for (const form of ["1.2.3.4", "::ffff:1.2.3.4", "::ffff:102:304", "::FFFF:0102:0304"]) {
    expect(normalizeIpAddress(form)).toBe("1.2.3.4");
    expect(networkKey(form)).toBe("v4:1.2.3.4");
  }
  expect(normalizeIpAddress("2001:db8:abcd:12::42")).toBe("2001:0db8:abcd:0012::/64");
  expect(normalizeIpAddress("FE80::1%eth0")).toBe("fe80:0000:0000:0000::/64");
  expect(normalizeIpAddress(null)).toBe("0.0.0.0");
  expect(normalizeIpAddress("garbage")).toBe("0.0.0.0");
});

test("only the edge's CF-Connecting-IP is a client address", () => {
  const spoofed = { "CF-Connecting-IP": "203.0.113.7", "X-Forwarded-For": "1.1.1.1" };
  expect(clientIp(requestWith(spoofed))).toBe("203.0.113.7");
  expect(clientIp(requestWith({ "X-Forwarded-For": "1.1.1.1" }))).toBeNull();
  expect(clientIp(requestWith({ "CF-Connecting-IP": "  " }))).toBeNull();
});

describe("rate limit binding", () => {
  test("a missing binding is an error; a refused key waits one period", async () => {
    let failure: unknown = null;
    try {
      await consumeRateLimit(undefined, "k");
    } catch (error) {
      failure = error;
    }
    expect(failure).toHaveProperty("message", "Rate limit binding is not configured");
    const binding = fakeRateLimit(2);
    expect(await consumeRateLimit(binding, "k")).toEqual({ allowed: true });
    expect(await consumeRateLimit(binding, "k")).toEqual({ allowed: true });
    expect(await consumeRateLimit(binding, "k")).toEqual({
      allowed: false,
      retryAfterSec: RATE_LIMIT_PERIOD_SEC,
    });
    expect(await consumeRateLimit(binding, "other")).toEqual({ allowed: true });
    expect(rateLimitHeaders(RATE_LIMIT_PERIOD_SEC).get("Retry-After")).toBe("60");
  });

  test("wrangler.jsonc declares the three limiters the code reads with the agreed numbers", () => {
    const limits = declaredLimits();
    const declared = limits.map(({ name, namespace_id, simple }) => [
      name,
      typeof namespace_id === "string" && /^[1-9]\d*$/u.test(namespace_id),
      simple.period,
    ]);
    expect(declared).toEqual([
      ["RL_ALLOWANCE_NET", true, 60],
      ["RL_WS_BROWSER", true, 60],
      ["RL_WS_NET", true, 60],
    ]);
    // The numbers live in one place, next to their reasons; the unit tests count by the same ones.
    expect(Object.fromEntries(limits.map(({ name, simple }) => [name, simple.limit]))).toEqual(
      FAKE_LIMITS,
    );
    expect(new Set(limits.map(({ namespace_id }) => namespace_id)).size).toBe(3);
  });
});

describe("relay limits", () => {
  test("the 61st connection of one browser is refused before it spends the network budget", async () => {
    const env = relayLimits();
    const browser = { browserId: "browser-00000001", ip: "203.0.113.7" };
    for (let connection = 0; connection < 60; connection++) {
      expect(await checkWsLimits(env, browser)).toEqual({ allowed: true });
    }
    expect(await checkWsLimits(env, browser)).toEqual({
      allowed: false,
      retryAfterSec: RATE_LIMIT_PERIOD_SEC,
      scope: "browser",
    });
    expect(env.RL_WS_NET.taken("v4:203.0.113.7")).toBe(60);
    // Another browser behind the same address is not affected by its neighbour's refusal.
    const neighbour = { ...browser, browserId: "browser-00000002" };
    expect(await checkWsLimits(env, neighbour)).toEqual({ allowed: true });
  });

  test("ten browsers behind one address are limited together exactly at the network limit", async () => {
    const env = relayLimits();
    const ip = "2001:db8:abcd::1";
    let admitted = 0;
    for (let browser = 0; browser < 10; browser++) {
      for (let connection = 0; connection < 60; connection++) {
        const verdict = await checkWsLimits(env, { browserId: `browser-${browser}`, ip });
        if (verdict.allowed) {
          admitted++;
        }
      }
    }
    expect(admitted).toBe(600);
    // A fresh browser, and another host of the same /48, are still refused by the network.
    const refused: WsLimitVerdict = {
      allowed: false,
      retryAfterSec: RATE_LIMIT_PERIOD_SEC,
      scope: "network",
    };
    expect(await checkWsLimits(env, { browserId: "browser-fresh", ip })).toEqual(refused);
    expect(
      await checkWsLimits(env, { browserId: "browser-fresh", ip: "2001:db8:abcd:ffff::9" }),
    ).toEqual(refused);
    expect(env.RL_WS_BROWSER.taken("browser-fresh")).toBe(2);
    const otherNetwork = { browserId: "browser-fresh", ip: "2001:db8:abce::1" };
    expect(await checkWsLimits(env, otherNetwork)).toEqual({ allowed: true });
  });

  test("an address that cannot be parsed shares one limited counter", async () => {
    const env = relayLimits();
    const unparsable: (null | string | undefined)[] = ["garbage", "", null, undefined];
    for (const [index, ip] of unparsable.entries()) {
      expect(await checkWsLimits(env, { browserId: `browser-${index}`, ip })).toEqual({
        allowed: true,
      });
    }
    expect(env.RL_WS_NET.taken(UNKNOWN_NETWORK_KEY)).toBe(unparsable.length);
  });

  test("a missing binding is an error rather than an open relay", async () => {
    const { RL_WS_NET: _counter, ...withoutNetwork } = relayLimits();
    const env = withoutNetwork as unknown as Pick<Env, "RL_WS_BROWSER" | "RL_WS_NET">;
    let failure: unknown = null;
    try {
      await checkWsLimits(env, { browserId: "browser-00000001", ip: "203.0.113.7" });
    } catch (error) {
      failure = error;
    }
    expect(failure).toHaveProperty("message", "Rate limit binding is not configured");
  });
});

describe("POST /v1/allowance limit", () => {
  test("the 31st allowance from one IPv6 /48 in a minute is refused before Turnstile", async () => {
    const fixture = allowanceFixture();
    const seen = verifications();
    for (let i = 0; i < 30; i++) {
      const issued = await issue(fixture, fromAddress("2001:db8:abcd::1", `10.0.0.${i}`), seen);
      expect(issued.status).toBe(200);
    }
    // Another host of the same /48 and any X-Forwarded-For: the same counter, still over the limit.
    const refused = await issue(fixture, fromAddress("2001:db8:abcd:ffff::9", "10.0.0.99"), seen);
    expect(refused.status).toBe(429);
    expect(refused.body).toMatchObject({ code: "rate_limited", retryAfterSec: 60 });
    expect(String(refused.body.message)).toContain("минуту");
    expect(refused.headers?.get("Retry-After")).toBe("60");
    expect(refused.headers?.has("Set-Cookie")).toBe(false);
    expect(seen.value).toBe(30);
    const elsewhere = await issue(fixture, fromAddress("203.0.113.7", "10.0.0.1"), seen);
    expect(elsewhere.status).toBe(200);
  });

  test("X-Forwarded-For cannot move a request to another counter", async () => {
    const fixture = allowanceFixture();
    const seen = verifications();
    for (let i = 0; i < 30; i++) {
      const issued = await issue(fixture, fromAddress("203.0.113.7", `198.51.100.${i}`), seen);
      expect(issued.status).toBe(200);
    }
    const spoofed = await issue(fixture, fromAddress("203.0.113.7", "198.51.100.255"), seen);
    expect(spoofed.status).toBe(429);
    // The IPv4-mapped spelling of the same address shares the counter.
    const mapped = await issue(
      fixture,
      allowanceRequest({ "CF-Connecting-IP": "::ffff:203.0.113.7" }),
      seen,
    );
    expect(mapped.status).toBe(429);
    expect(fixture.allowanceNet.taken("v4:203.0.113.7")).toBe(32);
  });

  test("requests without an address are limited together", async () => {
    const fixture = allowanceFixture();
    const seen = verifications();
    for (let i = 0; i < 30; i++) {
      expect((await issue(fixture, allowanceRequest({}), seen)).status).toBe(200);
    }
    const unparsable = await issue(
      fixture,
      allowanceRequest({ "CF-Connecting-IP": "not an address" }),
      seen,
    );
    expect(unparsable.status).toBe(429);
    expect(fixture.allowanceNet.taken(UNKNOWN_NETWORK_KEY)).toBe(31);
  });

  test("a missing binding fails the request instead of letting it through", async () => {
    const { RL_ALLOWANCE_NET: _counter, ...withoutBinding } = fakeRateLimits();
    const env = {
      ...withoutBinding,
      ALLOWANCE_JWT_SECRET: "test-rate-limit-secret",
    } as unknown as Env;
    const db = new TrackedD1(new SqliteD1Shim().asD1());
    const seen = verifications();
    let failure: unknown = null;
    try {
      await handleAllowance(
        env,
        db,
        allowanceRequest({}),
        { turnstileToken: "t" },
        {
          turnstileVerifier: seen.record,
        },
      );
    } catch (error) {
      failure = error;
    }
    expect(failure).toHaveProperty("message", "Rate limit binding is not configured");
    expect(seen.value).toBe(0);
  });
});
