import { expect, test } from "bun:test";
import { Buffer } from "node:buffer";

import { evaluateDnsProbe, evaluateHttpProbe, globalpingChecks, type GlobalpingDeps } from "./globalping.ts";

const fingerprint = "64f689615f5951e383a422f2c5dd6738fb458061ec4173175238f7a60bcff214";
const colons = fingerprint.toUpperCase().match(/../gu)!.join(":");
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
  expect(evaluateHttpProbe(httpResult, fingerprint, version)).toEqual([]);
});

test("flags substituted DNS answers, certificates, servers and bodies", () => {
  expect(
    evaluateDnsProbe({ ...dnsResult, answers: [{ ...dnsResult.answers[1]!, name: "hse.nalinor.dev.", value: "95.24.1.1" }] }),
  ).not.toEqual([]);
  expect(
    evaluateHttpProbe({ ...httpResult, tls: { ...httpResult.tls, fingerprint256: "00:11" } }, fingerprint, version),
  ).not.toEqual([]);
  expect(evaluateHttpProbe({ ...httpResult, tls: null }, fingerprint, version)).not.toEqual([]);
  expect(
    evaluateHttpProbe({ ...httpResult, headers: { server: "nginx" } }, fingerprint, version),
  ).not.toEqual([]);
  expect(evaluateHttpProbe({ ...httpResult, rawBody: '{"id":"evil"}' }, fingerprint, version)).not.toEqual([]);
  expect(evaluateHttpProbe({ ...httpResult, statusCode: 451 }, fingerprint, version)).not.toEqual([]);
  expect(evaluateHttpProbe({ ...httpResult, resolvedAddress: "104.21.0.1" }, fingerprint, version)).not.toEqual([]);
});

function api(options: {
  create?: number;
  dns?: unknown;
  http?: unknown;
  status?: string;
}): GlobalpingDeps & { bodies: unknown[] } {
  const bodies: unknown[] = [];
  return {
    bodies,
    sleep: async () => undefined,
    timeoutMs: 1_000,
    fetch: async (input, init) => {
      const url = String(input);
      if (init?.method === "POST") {
        const body = JSON.parse(String(init.body)) as { type: string };
        bodies.push(body);
        if (options.create && options.create !== 202) return new Response("{}", { status: options.create });
        return Response.json({ id: body.type + "-id", probesCount: 1 }, { status: 202 });
      }
      const type = url.endsWith("/dns-id") ? "dns" : "http";
      const result = type === "dns" ? (options.dns ?? dnsResult) : (options.http ?? httpResult);
      return Response.json({
        id: type + "-id",
        type,
        status: options.status ?? "finished",
        results: options.status === "in-progress" ? [] : [{ probe, result }],
      });
    },
  };
}

test("reports probe locations and passes when every probe agrees", async () => {
  const deps = api({});
  const outcome = await globalpingChecks({ fingerprint, version }, deps);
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

test("a mismatch from any probe is a discrepancy", async () => {
  const outcome = await globalpingChecks(
    { fingerprint, version },
    api({ http: { ...httpResult, rawBody: "<html>blocked</html>" } }),
  );
  expect(outcome.discrepancies).not.toEqual([]);
});

test("API errors, rate limits, timeouts and failed probes only warn", async () => {
  for (const deps of [
    api({ create: 429 }),
    api({ create: 500 }),
    api({ status: "in-progress" }),
    api({ http: { status: "failed", rawOutput: "connect ETIMEDOUT" } }),
    {
      fetch: async () => {
        throw new TypeError("fetch failed");
      },
      sleep: async () => undefined,
      timeoutMs: 1_000,
    },
  ]) {
    const outcome = await globalpingChecks({ fingerprint, version }, deps);
    expect(outcome.discrepancies).toEqual([]);
    expect(outcome.warnings).not.toEqual([]);
  }
});
