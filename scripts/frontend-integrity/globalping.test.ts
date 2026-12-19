import { expect, test } from "bun:test";
import { Buffer } from "node:buffer";

import { evaluateDnsProbe, evaluateHttpProbe, globalpingChecks, type GlobalpingDeps } from "./globalping.ts";

const fingerprint = "64f689615f5951e383a422f2c5dd6738fb458061ec4173175238f7a60bcff214";
const colons = fingerprint.toUpperCase().match(/../gu)!.join(":");
const deployedAt = Date.parse("2026-12-17T09:00:00Z");
const later = deployedAt + 60 * 60_000;
const expected = (now = later) => ({ fingerprints: [fingerprint], version, deployedAt, now });
const version = Buffer.from('{"id":"assets/index-DNfddInZ.js","builtAt":"2026-12-17T08:54:36.422Z"}');
const probe = {
  country: "RU",
  city: "Novosibirsk",
  asn: 8359,
  network: "MTS",
  tags: ["eyeball-network"],
  resolvers: ["8.8.8.8"],
};
const dnsResult = {
  status: "finished",
  statusCodeName: "NOERROR",
  resolver: "8.8.8.8",
  answers: [
    { name: "hse.nalinor.dev.", type: "CNAME", ttl: 300, class: "IN", value: "iamnalinor.github.io." },
    { name: "iamnalinor.github.io.", type: "A", ttl: 3600, class: "IN", value: "185.199.110.153" },
  ],
};
const httpResult = {
  status: "finished",
  statusCode: 200,
  headers: { server: "GitHub.com", "content-type": "application/json; charset=utf-8" },
  rawBody: version.toString("utf8"),
  truncated: false,
  resolvedAddress: "185.199.109.153",
  tls: {
    authorized: true,
    issuer: { O: "Let's Encrypt" },
    subject: { CN: "hse.nalinor.dev", alt: "DNS:hse.nalinor.dev" },
    fingerprint256: colons,
  },
};

test("accepts probes that see the GitHub Pages DNS, certificate, server and bytes", () => {
  expect(evaluateDnsProbe(dnsResult)).toEqual([]);
  expect(evaluateHttpProbe(httpResult, expected())).toEqual({ discrepancies: [], warnings: [], retry: [] });
});

test("flags substituted DNS answers, certificates, servers and bodies", () => {
  expect(
    evaluateDnsProbe({ ...dnsResult, answers: [{ ...dnsResult.answers[1]!, name: "hse.nalinor.dev.", value: "95.24.1.1" }] }),
  ).not.toEqual([]);
  const hard = (result: object) => evaluateHttpProbe({ ...httpResult, ...result }, expected()).discrepancies;
  expect(hard({ tls: { ...httpResult.tls, fingerprint256: "00:11", issuer: { O: "Evil CA" } } })).not.toEqual([]);
  expect(hard({ tls: { ...httpResult.tls, fingerprint256: "00:11", authorized: false } })).not.toEqual([]);
  expect(
    hard({ tls: { ...httpResult.tls, fingerprint256: "00:11", subject: { CN: "*.nalinor.dev", alt: "DNS:*.nalinor.dev" } } }),
  ).not.toEqual([]);
  expect(hard({ tls: null })).not.toEqual([]);
  expect(hard({ headers: { server: "nginx" } })).not.toEqual([]);
  expect(hard({ statusCode: 451 })).not.toEqual([]);
  expect(hard({ resolvedAddress: "104.21.0.1" })).not.toEqual([]);
});

test("another valid Let's Encrypt certificate for exactly the host is a rotation warning", () => {
  const outcome = evaluateHttpProbe({ ...httpResult, tls: { ...httpResult.tls, fingerprint256: "00:11" } }, expected());
  expect(outcome.discrepancies).toEqual([]);
  expect(outcome.warnings.join()).toContain("0011");
});

test("a stale version.json is accepted with a warning only shortly after the deploy", () => {
  const previous = { ...httpResult, rawBody: '{"id":"assets/index-OLD.js","builtAt":"2026-12-16T08:00:00Z"}' };
  const fresh = evaluateHttpProbe(previous, expected(deployedAt + 5 * 60_000));
  expect(fresh).toEqual({ discrepancies: [], warnings: [expect.stringContaining("version.json")], retry: [] });
  expect(evaluateHttpProbe(previous, expected()).retry).not.toEqual([]);
  const html = evaluateHttpProbe({ ...httpResult, rawBody: "<html>blocked</html>" }, expected(deployedAt + 60_000));
  expect(html.retry).not.toEqual([]);
});

function api(options: {
  create?: number;
  dns?: unknown;
  http?: unknown[];
  status?: string;
}): GlobalpingDeps & { bodies: unknown[]; sleeps: number[] } {
  const bodies: unknown[] = [];
  const sleeps: number[] = [];
  let httpCount = 0;
  return {
    bodies,
    sleeps,
    sleep: async (ms) => {
      sleeps.push(ms);
    },
    timeoutMs: 1_000,
    fetch: async (input, init) => {
      const url = String(input);
      if (init?.method === "POST") {
        const body = JSON.parse(String(init.body)) as { type: string };
        bodies.push(body);
        if (options.create && options.create !== 202) return new Response("{}", { status: options.create });
        const id = body.type === "http" ? `http-${httpCount++}` : "dns-id";
        return Response.json({ id, probesCount: 1 }, { status: 202 });
      }
      const id = url.split("/").at(-1)!;
      const type = id.startsWith("dns") ? "dns" : "http";
      const result =
        type === "dns"
          ? (options.dns ?? dnsResult)
          : (options.http?.[Math.min(Number(id.slice(5)), options.http.length - 1)] ?? httpResult);
      return Response.json({
        id,
        type,
        status: options.status ?? "finished",
        results: options.status === "in-progress" ? [] : [{ probe, result }],
      });
    },
  };
}

test("reports probe locations and passes when every probe agrees", async () => {
  const deps = api({});
  const outcome = await globalpingChecks(expected(), deps);
  expect(outcome.discrepancies).toEqual([]);
  expect(outcome.warnings).toEqual([]);
  expect(outcome.probes).toEqual([
    expect.objectContaining({ measurement: "dns", city: "Novosibirsk", asn: 8359, network: "MTS" }),
    expect.objectContaining({ measurement: "http", city: "Novosibirsk", asn: 8359, network: "MTS" }),
  ]);
  expect(deps.bodies).toEqual([
    expect.objectContaining({ type: "dns", target: "hse.nalinor.dev", locations: [{ magic: "RU+eyeball-network", limit: 3 }] }),
    expect.objectContaining({ type: "http", target: "hse.nalinor.dev" }),
  ]);
});

test("a body mismatch is measured again after a pause and fails only if it persists", async () => {
  const blocked = { ...httpResult, rawBody: "<html>blocked</html>" };
  const recovered = api({ http: [blocked, httpResult] });
  const first = await globalpingChecks(expected(), recovered);
  expect(first.discrepancies).toEqual([]);
  expect(Math.max(...recovered.sleeps)).toBeGreaterThanOrEqual(60_000);
  expect(recovered.bodies.filter((body) => (body as { type: string }).type === "http")).toHaveLength(2);
  const persistent = await globalpingChecks(expected(), api({ http: [blocked, blocked] }));
  expect(persistent.discrepancies.join()).toContain("version.json");
});

test("API errors, rate limits, timeouts and failed probes only warn", async () => {
  for (const deps of [
    api({ create: 429 }),
    api({ create: 500 }),
    api({ status: "in-progress" }),
    api({ http: [{ status: "failed", rawOutput: "connect ETIMEDOUT" }] }),
    {
      fetch: async () => {
        throw new TypeError("fetch failed");
      },
      sleep: async () => undefined,
      timeoutMs: 1_000,
    },
  ]) {
    const outcome = await globalpingChecks(expected(), deps);
    expect(outcome.discrepancies).toEqual([]);
    expect(outcome.warnings).not.toEqual([]);
  }
});
