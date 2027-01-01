import { expect, test } from "bun:test";
import { Buffer } from "node:buffer";

import { globalpingChecks, type GlobalpingDeps } from "../../../scripts/integrity/globalping.ts";
import addresses from "../../support/network-addresses.json";

const fingerprint = "64f689615f5951e383a422f2c5dd6738fb458061ec4173175238f7a60bcff214";
const colons = [...fingerprint.toUpperCase().matchAll(/../gu)].map((match) => match[0]).join(":");
const deployedAt = Date.parse("2026-12-17T09:00:00Z");
const later = deployedAt + 60 * 60_000;
const expected = (now = later) => ({ fingerprints: [fingerprint], version, deployedAt, now });
const version = Buffer.from(
  '{"id":"assets/index-DNfddInZ.js","builtAt":"2026-12-17T08:54:36.422Z"}',
);
const probe = {
  country: "RU",
  city: "Novosibirsk",
  asn: 8359,
  network: "MTS",
  tags: ["eyeball-network"],
  resolvers: [addresses.resolver],
};
const dnsResult = {
  status: "finished",
  statusCodeName: "NOERROR",
  resolver: addresses.resolver,
  answers: [
    {
      name: "hse.nalinor.dev.",
      type: "CNAME",
      ttl: 300,
      class: "IN",
      value: "iamnalinor.github.io.",
    },
    { name: "iamnalinor.github.io.", type: "A", ttl: 3600, class: "IN", value: addresses.third },
  ],
};
const httpResult = {
  status: "finished",
  statusCode: 200,
  headers: { server: "GitHub.com", "content-type": "application/json; charset=utf-8" },
  rawBody: version.toString("utf8"),
  truncated: false,
  resolvedAddress: addresses.second,
  tls: {
    authorized: true,
    issuer: { O: "Let's Encrypt" },
    subject: { CN: "hse.nalinor.dev", alt: "DNS:hse.nalinor.dev" },
    fingerprint256: colons,
  },
};

function api(options: {
  create?: number;
  dns?: unknown;
  http?: unknown[];
  retryAsn?: number;
  status?: string;
}): GlobalpingDeps & { bodies: unknown[]; sleeps: number[] } {
  const bodies: unknown[] = [];
  const sleeps: number[] = [];
  let httpCount = 0;
  const httpResponse = (id: string) =>
    options.http?.[Math.min(Number(id.slice(5)), options.http.length - 1)] ?? httpResult;
  const measurement = (url: string) => {
    const id = url.split("/").at(-1) ?? "";
    const type = id.startsWith("dns") ? "dns" : "http";
    const result = type === "dns" ? (options.dns ?? dnsResult) : httpResponse(id);
    return Response.json({
      id,
      type,
      status: options.status ?? "finished",
      results:
        options.status === "in-progress"
          ? []
          : [
              {
                probe:
                  id === "http-1" && options.retryAsn !== undefined
                    ? { ...probe, asn: options.retryAsn }
                    : probe,
                result,
              },
            ],
    });
  };
  return {
    bodies,
    sleeps,
    sleep: (ms) => {
      sleeps.push(ms);
      return Promise.resolve();
    },
    timeoutMs: 1000,
    fetch: async (input, init) => {
      await Promise.resolve();

      if (init?.method === "POST") {
        const body = JSON.parse(typeof init.body === "string" ? init.body : "") as { type: string };
        bodies.push(body);
        if (options.create !== undefined && options.create !== 202) {
          return new Response("{}", { status: options.create });
        }
        const id = body.type === "http" ? `http-${httpCount++}` : "dns-id";
        return Response.json({ id, probesCount: 1 }, { status: 202 });
      }
      return measurement(input);
    },
  };
}

test("reports probe locations and passes when every probe agrees", async () => {
  const deps = api({});
  const outcome = await globalpingChecks(expected(), deps);
  expect(outcome.discrepancies).toEqual([]);
  expect(outcome.warnings).toEqual([]);
  expect(outcome.probes).toHaveLength(2);
  expect(outcome.probes[0]).toMatchObject({
    measurement: "dns",
    city: "Novosibirsk",
    asn: 8359,
    network: "MTS",
  });
  expect(outcome.probes[1]).toMatchObject({
    measurement: "http",
    city: "Novosibirsk",
    asn: 8359,
    network: "MTS",
  });
  expect(deps.bodies).toEqual([
    expect.objectContaining({
      type: "dns",
      target: "hse.nalinor.dev",
      locations: [{ magic: "RU+eyeball-network", limit: 3 }],
    }),
    expect.objectContaining({ type: "http", target: "hse.nalinor.dev" }),
  ]);
});

test("warns when a probe returns only Pages addresses but rejects an incorrect alias", async () => {
  const address = { ...dnsResult.answers[1], name: "hse.nalinor.dev." };
  const dns = { ...dnsResult, resolver: "private", answers: [address] };
  const report = await globalpingChecks(expected(), api({ dns }));
  expect(report.discrepancies).toEqual([]);
  expect(report.warnings.join(" ")).toContain("CNAME missing");

  const alias = { ...dnsResult.answers[0], value: "unexpected.example." };
  const wrong = { ...dns, answers: [alias, address] };
  expect(
    (await globalpingChecks(expected(), api({ dns: wrong }))).discrepancies.join(" "),
  ).toContain("unexpected.example.");
});

test("a Pages address for an unrelated name cannot stand in for the site", async () => {
  const unrelated = { ...dnsResult.answers[1], name: "unrelated.example." };
  const site = { ...dnsResult.answers[1], name: "hse.nalinor.dev." };
  for (const answers of [
    [],
    [unrelated],
    [site, unrelated],
    [site, { ...site, value: addresses.wrongHost }],
  ]) {
    const report = await globalpingChecks(expected(), api({ dns: { ...dnsResult, answers } }));
    expect(report.discrepancies.join(" ")).toContain("CNAME missing");
  }
});

test("reports DNS and HTTPS discrepancies from the measuring network", async () => {
  const dns = {
    ...dnsResult,
    answers: [{ ...dnsResult.answers[1], name: "hse.nalinor.dev.", value: addresses.wrongHost }],
  };
  expect((await globalpingChecks(expected(), api({ dns }))).discrepancies).not.toEqual([]);
  for (const change of [
    { tls: { ...httpResult.tls, fingerprint256: "00:11", issuer: { O: "Evil CA" } } },
    { tls: { ...httpResult.tls, authorized: false } },
    {
      tls: {
        ...httpResult.tls,
        fingerprint256: "00:11",
        subject: { CN: "*.nalinor.dev", alt: "DNS:*.nalinor.dev" },
      },
    },
    { tls: null },
    { headers: { server: "nginx" } },
    { statusCode: 451 },
    { resolvedAddress: addresses.proxy },
  ]) {
    const report = await globalpingChecks(
      expected(),
      api({ http: [{ ...httpResult, ...change }] }),
    );
    expect(report.discrepancies).not.toEqual([]);
  }
});

test("valid certificate rotation only warns", async () => {
  const rotated = { ...httpResult, tls: { ...httpResult.tls, fingerprint256: "00:11" } };
  const report = await globalpingChecks(expected(), api({ http: [rotated] }));
  expect(report.discrepancies).toEqual([]);
  expect(report.warnings.join(",")).toContain("0011");
});

test("only the known previous version is tolerated briefly after deployment", async () => {
  const previous = {
    ...httpResult,
    rawBody: '{"id":"assets/index-OLD.js","builtAt":"2026-12-16T08:00:00Z"}',
  };
  const early = expected(deployedAt + 5 * 60_000);
  const known = { ...early, previousVersionDigest: Bun.SHA256.hash(previous.rawBody, "hex") };
  const report = await globalpingChecks(known, api({ http: [previous] }));
  expect(report.discrepancies).toEqual([]);
  expect(report.warnings.join(",")).toContain("version.json");
  for (const config of [
    early,
    { ...known, now: later },
    { ...known, previousVersionDigest: "0".repeat(64) },
  ]) {
    const stale = await globalpingChecks(config, api({ http: [previous] }));
    expect(stale.discrepancies.join(",")).toContain("version.json");
  }
});

test("a body mismatch is measured again after a pause and fails only if it persists", async () => {
  const blocked = { ...httpResult, rawBody: "<html>blocked</html>" };
  const recovered = api({ http: [blocked, httpResult] });
  const first = await globalpingChecks(expected(), recovered);
  expect(first.discrepancies).toEqual([]);
  expect(Math.max(...recovered.sleeps)).toBeGreaterThanOrEqual(60_000);
  expect(
    recovered.bodies.filter((body) => (body as { type: string }).type === "http"),
  ).toHaveLength(2);
  const persistent = await globalpingChecks(expected(), api({ http: [blocked, blocked] }));
  expect(persistent.discrepancies.join(",")).toContain("version.json");
});

test("rejects malformed measurement IDs before requesting results", async () => {
  const methods: string[] = [];
  const result = await globalpingChecks(expected(), {
    fetch: async (_url, init) => {
      await Promise.resolve();
      methods.push(init?.method ?? "GET");
      return Response.json({ id: "../invalid" }, { status: 202 });
    },
  });
  expect(methods).toEqual(["POST", "POST"]);
  expect(result.warnings.join(",")).toContain("invalid measurement ID");
});

test("API errors, rate limits, timeouts and failed probes only warn", async () => {
  for (const deps of [
    api({ create: 429 }),
    api({ create: 500 }),
    api({ status: "in-progress" }),
    api({ http: [{ status: "failed", rawOutput: "connect ETIMEDOUT" }] }),
    api({ http: [{ status: "finished", statusCode: 504 }] }),
    {
      fetch: () => Promise.reject(new TypeError("fetch failed")),
      sleep: () => Promise.resolve(),
      timeoutMs: 1000,
    },
  ]) {
    const outcome = await globalpingChecks(expected(), deps);
    expect(outcome.discrepancies).toEqual([]);
    expect(outcome.warnings).not.toEqual([]);
  }
});

test("a temporary server error only warns, but a wrong address still counts", async () => {
  const failed = { ...httpResult, statusCode: 503, headers: { server: "Varnish" }, rawBody: "" };
  const outage = await globalpingChecks(expected(), api({ http: [failed] }));
  expect(outage.discrepancies).toEqual([]);
  expect(outage.warnings.join(",")).toContain("HTTP 503");
  const proxied = { ...failed, resolvedAddress: addresses.proxy };
  const intercepted = await globalpingChecks(expected(), api({ http: [proxied] }));
  expect(intercepted.discrepancies.join(",")).toContain("outside the address range");
});

test("a different network cannot resolve a mismatch, even just after deployment", async () => {
  const unknown = { ...httpResult, rawBody: '{"id":"unknown","builtAt":"2000-01-01"}' };
  const outcome = await globalpingChecks(
    expected(deployedAt + 60_000),
    api({ http: [unknown, httpResult], retryAsn: 123 }),
  );
  expect(outcome.discrepancies).toEqual([]);
  expect(outcome.probes.find((p) => p.measurement === "http")).toMatchObject({
    asn: 8359,
    network: "MTS",
    retry: "unverified",
    utc: new Date(deployedAt + 60_000).toISOString(),
    reasons: [expect.stringContaining("version.json")],
  });
  expect(outcome.warnings.join(",")).toContain("AS8359");
});

test("aborting releases both outstanding requests and the retry timer", async () => {
  const first = new AbortController();
  let cancelled = 0;
  const running = globalpingChecks(expected(), {
    signal: first.signal,
    fetch: async (_, init) =>
      await new Promise<Response>((_resolve, reject) =>
        init?.signal?.addEventListener("abort", () => {
          cancelled++;
          reject(new DOMException("", "AbortError"));
        }),
      ),
  });
  first.abort();
  await running;
  expect(cancelled).toBe(2);

  const second = new AbortController();
  const deps = api({ http: [{ ...httpResult, rawBody: "unexpected" }] });
  const retrying = globalpingChecks(expected(), { signal: second.signal, fetch: deps.fetch });
  await Bun.sleep(20);
  second.abort();
  await retrying;
  expect(deps.bodies).toHaveLength(2);
});

test("timeouts retain any evidence of interception without requiring an address or certificate", async () => {
  for (const statusCode of [408, 504]) {
    const result = { status: "finished", statusCode };
    const check = async (evidence: object) =>
      await globalpingChecks(expected(), api({ http: [{ ...result, ...evidence }] }));
    const empty = await check({});
    expect(empty.discrepancies).toEqual([]);
    expect(empty.warnings.join(",")).toContain("timed out");
    const wrongAddress = await check({ resolvedAddress: addresses.proxy });
    expect(wrongAddress.discrepancies.join(",")).toContain("outside the address range");
    const failed = await check({ tls: { authorized: false } });
    expect(failed.discrepancies.join(",")).toContain("certificate chain validation failed");
    expect(failed.discrepancies.join(",")).not.toContain("missing certificate");
    const wrongCert = await check({ tls: { fingerprint256: "ab".repeat(32) } });
    expect(wrongCert.discrepancies.join(",")).toContain("ab".repeat(32));
  }
});
