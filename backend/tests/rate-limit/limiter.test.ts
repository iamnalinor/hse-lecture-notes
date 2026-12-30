import { describe, expect, test } from "bun:test";
import path from "node:path";
import { experimental_readRawConfig, type Unstable_RawConfig } from "wrangler";

import type { TurnstileVerifyResult } from "../../src/auth/session";
import type { Env } from "../../src/types";

import { handleAllowance } from "../../src/allowance/legacy";
import { TrackedD1 } from "../../src/db";
import { clientIp, normalizeIpAddress } from "../../src/http/ip-address";
import {
  consumeRateLimit,
  RATE_LIMIT_PERIOD_SEC,
  rateLimitHeaders,
} from "../../src/rate-limit/limiter";
import { networkKey, UNKNOWN_NETWORK_KEY } from "../../src/rate-limit/network-key";
import {
  checkVisitorLimits,
  type VisitorSubject,
  type VisitorVerdict,
} from "../../src/rate-limit/visitor-limits";
import { SqliteD1Shim } from "../support/d1";
import {
  FAKE_LIMITS,
  type FakeRateLimit,
  fakeRateLimit,
  fakeRateLimits,
} from "../support/rate-limit";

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
  const allowanceNet = fakeRateLimit(FAKE_LIMITS.ALLOWANCE_RATE_LIMIT_PER_NETWORK);
  const env = {
    ALLOWANCE_JWT_SECRET: "test-rate-limit-secret",
    BROWSER_TOKEN_SECRET: "test-rate-limit-secret",
    TURNSTILE_SECRET_KEY: "turnstile-secret",
    TURNSTILE_EXPECTED_HOSTNAMES: "hse.nalinor.dev",
    ...fakeRateLimits(),
    ALLOWANCE_RATE_LIMIT_PER_NETWORK: allowanceNet,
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
    // eslint-disable-next-line @typescript-eslint/promise-function-async -- a synchronous fake: it returns an already settled promise
    record: (): Promise<TurnstileVerifyResult> => {
      count += 1;
      return Promise.resolve({ ok: true });
    },
  };
};

const issue = async (fixture: Fixture, request: Request, seen: ReturnType<typeof verifications>) =>
  await handleAllowance(
    { body: { turnstileToken: "turnstile" }, db: fixture.db, env: fixture.env, request },
    { turnstileVerifier: seen.record },
  );

const relayLimits = () => ({
  RELAY_RATE_LIMIT_PER_BROWSER: fakeRateLimit(FAKE_LIMITS.RELAY_RATE_LIMIT_PER_BROWSER),
  RELAY_RATE_LIMIT_PER_NETWORK: fakeRateLimit(FAKE_LIMITS.RELAY_RATE_LIMIT_PER_NETWORK),
});

/** The `ratelimits` of `wrangler.jsonc`, parsed by Wrangler's own config reader. */
function declaredLimits(): NonNullable<Unstable_RawConfig["ratelimits"]> {
  const configPath = path.resolve(import.meta.dir, "../../wrangler.jsonc");
  const { rawConfig } = experimental_readRawConfig({ config: configPath });
  if (rawConfig.ratelimits === undefined) {
    throw new Error("wrangler.jsonc declares no rate limit binding");
  }
  return rawConfig.ratelimits;
}

describe("networkKey", () => {
  test.each([
    ["203.0.113.7", "v4:203.0.113.7"],
    [" 203.0.113.7 ", "v4:203.0.113.7"],
    // eslint-disable-next-line sonarjs/no-hardcoded-ip -- an IPv4-mapped address of a documentation range (RFC 5737): this spelling is the case under test
    ["::ffff:198.51.100.9", "v4:198.51.100.9"],
    // eslint-disable-next-line sonarjs/no-hardcoded-ip -- the same mapped address with its two hex groups
    ["::ffff:c633:6409", "v4:198.51.100.9"],
    // eslint-disable-next-line sonarjs/no-hardcoded-ip -- the same mapped address written out in full
    ["0:0:0:0:0:ffff:198.51.100.9", "v4:198.51.100.9"],
    // eslint-disable-next-line sonarjs/no-hardcoded-ip -- the hex groups of a mapped address in upper case
    ["::FFFF:C633:6409", "v4:198.51.100.9"],
    ["2001:db8:abcd:12::42", "v6:2001:db8:abcd"],
    ["2001:db8:00ab:cd12:0000:0000:0000:0042", "v6:2001:db8:ab"],
    ["2001:db8:ABCD:12::42", "v6:2001:db8:abcd"],
    // eslint-disable-next-line sonarjs/no-hardcoded-ip -- a link-local address with a zone index
    ["fe80::1%eth0", "v6:fe80:0:0"],
    ["fe80::1%eth~0", "v6:fe80:0:0"],
    // Every character a zone id may hold (RFC 6874 `unreserved`).
    ["fe80::1%eth0.100_Virtual~lan-1", "v6:fe80:0:0"],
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
    // A zone index has to be an interface name: a bare `%`, a second one or a blank is a broken address.
    "fe80::1%",
    "fe80::1%%",
    "fe80::1%eth0%",
    "fe80::1%eth 0",
    "fe80::1%K",
    "fe80::1%ſ",
  ])("gives %p no key of its own", (ip) => {
    expect(networkKey(ip)).toBe(UNKNOWN_NETWORK_KEY);
  });

  test("an address nobody can parse is limited together and never skipped", () => {
    expect(UNKNOWN_NETWORK_KEY).not.toBe("v4:0.0.0.0");
    expect(networkKey(null)).toBe(networkKey("garbage"));
  });
});

test("quota identity and limit keys agree on IPv4-mapped addresses", () => {
  // eslint-disable-next-line sonarjs/no-hardcoded-ip -- one documentation-range address (RFC 5737) in its four spellings
  for (const form of ["192.0.2.9", "::ffff:192.0.2.9", "::ffff:c000:209", "::FFFF:C000:0209"]) {
    expect(normalizeIpAddress(form)).toBe("192.0.2.9");
    expect(networkKey(form)).toBe("v4:192.0.2.9");
  }
  // eslint-disable-next-line sonarjs/no-hardcoded-ip -- the /64 of a documentation-range address (RFC 3849), zero-padded as the Worker prints it
  expect(normalizeIpAddress("2001:db8:abcd:12::42")).toBe("2001:0db8:abcd:0012::/64");
  // eslint-disable-next-line sonarjs/no-hardcoded-ip -- a link-local address with a zone index
  expect(normalizeIpAddress("FE80::1%eth0")).toBe("fe80:0000:0000:0000::/64");
  expect(normalizeIpAddress("fe80::1%")).toBe("0.0.0.0");
  expect(normalizeIpAddress(null)).toBe("0.0.0.0");
  expect(normalizeIpAddress("garbage")).toBe("0.0.0.0");
});

test("only the edge's CF-Connecting-IP is a client address", () => {
  const spoofed = { "CF-Connecting-IP": "203.0.113.7", "X-Forwarded-For": "192.0.2.1" };
  expect(clientIp(requestWith(spoofed))).toBe("203.0.113.7");
  expect(clientIp(requestWith({ "X-Forwarded-For": "192.0.2.1" }))).toBeNull();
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

  test("wrangler.jsonc declares the limiters the code reads with the agreed numbers", () => {
    const limits = declaredLimits();
    const declared = limits.map(({ name, namespace_id, simple }) => [
      name,
      typeof namespace_id === "string" && /^[1-9]\d*$/u.test(namespace_id),
      simple.period,
    ]);
    expect(declared).toEqual([
      ["ALLOWANCE_RATE_LIMIT_PER_NETWORK", true, 60],
      ["RELAY_RATE_LIMIT_PER_BROWSER", true, 60],
      ["RELAY_RATE_LIMIT_PER_NETWORK", true, 60],
      ["GRADES_RATE_LIMIT_PER_NETWORK", true, 60],
      ["TELEGRAM_WEBHOOK_INSTALL_RATE_LIMIT", true, 60],
    ]);
    // The numbers live in one place, next to their reasons; the unit tests count by the same ones.
    expect(Object.fromEntries(limits.map(({ name, simple }) => [name, simple.limit]))).toEqual(
      FAKE_LIMITS,
    );
    expect(new Set(limits.map(({ namespace_id }) => namespace_id)).size).toBe(limits.length);
  });
});

const checkRelay = async (
  env: Pick<Env, "RELAY_RATE_LIMIT_PER_BROWSER" | "RELAY_RATE_LIMIT_PER_NETWORK">,
  subject: VisitorSubject,
): Promise<VisitorVerdict> =>
  await checkVisitorLimits(
    { perBrowser: env.RELAY_RATE_LIMIT_PER_BROWSER, perNetwork: env.RELAY_RATE_LIMIT_PER_NETWORK },
    subject,
  );

describe("relay limits", () => {
  test("a connection past the per-browser limit is refused before it spends the network budget", async () => {
    const env = relayLimits();
    const browser = { browserId: "browser-00000001", ip: "203.0.113.7" };
    for (let connection = 0; connection < FAKE_LIMITS.RELAY_RATE_LIMIT_PER_BROWSER; connection++) {
      expect(await checkRelay(env, browser)).toEqual({ allowed: true });
    }
    expect(await checkRelay(env, browser)).toEqual({
      allowed: false,
      retryAfterSec: RATE_LIMIT_PERIOD_SEC,
      scope: "browser",
    });
    expect(env.RELAY_RATE_LIMIT_PER_NETWORK.taken("v4:203.0.113.7")).toBe(
      FAKE_LIMITS.RELAY_RATE_LIMIT_PER_BROWSER,
    );
    // Another browser behind the same address is not affected by its neighbour's refusal.
    const neighbour = { ...browser, browserId: "browser-00000002" };
    expect(await checkRelay(env, neighbour)).toEqual({ allowed: true });
  });

  test("multiple browsers behind one address are limited together exactly at the network limit", async () => {
    const env = relayLimits();
    const ip = "2001:db8:abcd::1";
    let admitted = 0;
    for (let browser = 0; browser < 5; browser++) {
      for (
        let connection = 0;
        connection < FAKE_LIMITS.RELAY_RATE_LIMIT_PER_BROWSER;
        connection++
      ) {
        const verdict = await checkRelay(env, { browserId: `browser-${browser}`, ip });
        if (verdict.allowed) {
          admitted++;
        }
      }
    }
    expect(admitted).toBe(FAKE_LIMITS.RELAY_RATE_LIMIT_PER_NETWORK);
    // A fresh browser, and another host of the same /48, are still refused by the network.
    const refused: VisitorVerdict = {
      allowed: false,
      retryAfterSec: RATE_LIMIT_PERIOD_SEC,
      scope: "network",
    };
    expect(await checkRelay(env, { browserId: "browser-fresh", ip })).toEqual(refused);
    expect(
      await checkRelay(env, { browserId: "browser-fresh", ip: "2001:db8:abcd:ffff::9" }),
    ).toEqual(refused);
    expect(env.RELAY_RATE_LIMIT_PER_BROWSER.taken("browser-fresh")).toBe(2);
    const otherNetwork = { browserId: "browser-fresh", ip: "2001:db8:abce::1" };
    expect(await checkRelay(env, otherNetwork)).toEqual({ allowed: true });
  });

  test("an address that cannot be parsed shares one limited counter", async () => {
    const env = relayLimits();
    const unparsable: (null | string | undefined)[] = ["garbage", "", null, undefined];
    for (const [index, ip] of unparsable.entries()) {
      expect(await checkRelay(env, { browserId: `browser-${index}`, ip })).toEqual({
        allowed: true,
      });
    }
    expect(env.RELAY_RATE_LIMIT_PER_NETWORK.taken(UNKNOWN_NETWORK_KEY)).toBe(unparsable.length);
  });

  test("a missing binding is an error rather than an open relay", async () => {
    const { RELAY_RATE_LIMIT_PER_NETWORK: _counter, ...withoutNetwork } = relayLimits();
    const env = withoutNetwork as unknown as Pick<
      Env,
      "RELAY_RATE_LIMIT_PER_BROWSER" | "RELAY_RATE_LIMIT_PER_NETWORK"
    >;
    let failure: unknown = null;
    try {
      await checkRelay(env, { browserId: "browser-00000001", ip: "203.0.113.7" });
    } catch (error) {
      failure = error;
    }
    expect(failure).toHaveProperty("message", "Rate limit binding is not configured");
  });
});

describe("POST /v1/allowance limit", () => {
  test("an allowance past the per-network limit from one IPv6 /48 in a minute is refused before Turnstile", async () => {
    const fixture = allowanceFixture();
    const seen = verifications();
    for (let i = 0; i < FAKE_LIMITS.ALLOWANCE_RATE_LIMIT_PER_NETWORK; i++) {
      const issued = await issue(fixture, fromAddress("2001:db8:abcd::1", `192.0.2.${i}`), seen);
      expect(issued.status).toBe(200);
    }
    // Another host of the same /48 and any X-Forwarded-For: the same counter, still over the limit.
    const refused = await issue(fixture, fromAddress("2001:db8:abcd:ffff::9", "192.0.2.99"), seen);
    expect(refused.status).toBe(429);
    expect(refused.body).toMatchObject({ code: "rate_limited", retryAfterSec: 60 });
    expect(String(refused.body.message)).toContain("минуту");
    expect(refused.headers?.get("Retry-After")).toBe("60");
    expect(refused.headers?.has("Set-Cookie")).toBe(false);
    expect(seen.value).toBe(FAKE_LIMITS.ALLOWANCE_RATE_LIMIT_PER_NETWORK);
    const elsewhere = await issue(fixture, fromAddress("203.0.113.7", "192.0.2.1"), seen);
    expect(elsewhere.status).toBe(200);
  });

  test("X-Forwarded-For cannot move a request to another counter", async () => {
    const fixture = allowanceFixture();
    const seen = verifications();
    for (let i = 0; i < FAKE_LIMITS.ALLOWANCE_RATE_LIMIT_PER_NETWORK; i++) {
      const issued = await issue(fixture, fromAddress("203.0.113.7", `198.51.100.${i}`), seen);
      expect(issued.status).toBe(200);
    }
    const spoofed = await issue(fixture, fromAddress("203.0.113.7", "198.51.100.255"), seen);
    expect(spoofed.status).toBe(429);
    // The IPv4-mapped spelling of the same address shares the counter.
    // eslint-disable-next-line sonarjs/no-hardcoded-ip -- the IPv4-mapped spelling of a documentation-range address (RFC 5737)
    const mappedRequest = allowanceRequest({ "CF-Connecting-IP": "::ffff:203.0.113.7" });
    const mapped = await issue(fixture, mappedRequest, seen);
    expect(mapped.status).toBe(429);
    expect(fixture.allowanceNet.taken("v4:203.0.113.7")).toBe(
      FAKE_LIMITS.ALLOWANCE_RATE_LIMIT_PER_NETWORK + 2,
    );
  });

  test("requests without an address are limited together", async () => {
    const fixture = allowanceFixture();
    const seen = verifications();
    for (let i = 0; i < FAKE_LIMITS.ALLOWANCE_RATE_LIMIT_PER_NETWORK; i++) {
      expect((await issue(fixture, allowanceRequest({}), seen)).status).toBe(200);
    }
    const unparsable = await issue(
      fixture,
      allowanceRequest({ "CF-Connecting-IP": "not an address" }),
      seen,
    );
    expect(unparsable.status).toBe(429);
    expect(fixture.allowanceNet.taken(UNKNOWN_NETWORK_KEY)).toBe(
      FAKE_LIMITS.ALLOWANCE_RATE_LIMIT_PER_NETWORK + 1,
    );
  });

  test("a missing binding fails the request instead of letting it through", async () => {
    const { ALLOWANCE_RATE_LIMIT_PER_NETWORK: _counter, ...withoutBinding } = fakeRateLimits();
    const env = {
      ...withoutBinding,
      ALLOWANCE_JWT_SECRET: "test-rate-limit-secret",
    } as unknown as Env;
    const db = new TrackedD1(new SqliteD1Shim().asD1());
    const seen = verifications();
    let failure: unknown = null;
    try {
      await handleAllowance(
        { body: { turnstileToken: "t" }, db, env, request: allowanceRequest({}) },
        { turnstileVerifier: seen.record },
      );
    } catch (error) {
      failure = error;
    }
    expect(failure).toHaveProperty("message", "Rate limit binding is not configured");
    expect(seen.value).toBe(0);
  });
});
