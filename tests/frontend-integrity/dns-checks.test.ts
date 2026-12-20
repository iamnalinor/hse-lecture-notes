import { expect, test } from "bun:test";
import { Buffer } from "node:buffer";

import {
  checkDomain,
  decodeResponse,
  encodeQuery,
  expectedDs,
  type DnsRecord,
  type DomainDeps,
  type PeerCertificate,
} from "../../scripts/frontend-integrity/dns-checks.ts";

const fingerprint =
  "64:F6:89:61:5F:59:51:E3:83:A4:22:F2:C5:DD:67:38:FB:45:80:61:EC:41:73:17:52:38:F7:A6:0B:CF:F2:14";
const goodHost: DnsRecord[] = [
  { name: "hse.nalinor.dev.", type: 5, ttl: 300, data: "iamnalinor.github.io." },
  { name: "iamnalinor.github.io.", type: 1, ttl: 3600, data: "185.199.108.153" },
  { name: "iamnalinor.github.io.", type: 1, ttl: 3600, data: "185.199.111.153" },
];
const goodCert: PeerCertificate = {
  fingerprint256: fingerprint,
  issuerOrganization: "Let's Encrypt",
  subjectAltName: "DNS:hse.nalinor.dev",
  authorized: true,
};

test("encodes a DNS query and decodes compressed answers with TTLs", () => {
  const query = encodeQuery(0x1234, "hse.nalinor.dev", 5);
  expect(query.readUInt16BE(0)).toBe(0x1234);
  expect(query.readUInt16BE(4)).toBe(1);
  const question = query.subarray(12);
  const response = Buffer.concat([
    Buffer.from([0x12, 0x34, 0x84, 0x00, 0, 1, 0, 1, 0, 0, 0, 0]),
    question,
    Buffer.from([0xc0, 12, 0, 5, 0, 1, 0, 0, 1, 44, 0, 22]),
    Buffer.from([10, ...Buffer.from("iamnalinor"), 6, ...Buffer.from("github"), 2, ...Buffer.from("io"), 0]),
  ]);
  expect(decodeResponse(response, 0x1234)).toEqual({
    aa: true,
    rcode: 0,
    records: [{ name: "hse.nalinor.dev.", type: 5, ttl: 300, data: "iamnalinor.github.io." }],
  });
  expect(() => decodeResponse(response, 0x4321)).toThrow();
});

function fakes(overrides: {
  host?: readonly DnsRecord[];
  ns?: readonly string[];
  ds?: readonly string[];
  ttl?: number;
  authoritative?: "fail";
  certificate?: Partial<PeerCertificate>;
  rotateOnce?: boolean;
  server?: string;
  headStatus?: number;
  offline?: "doh" | "tls" | "head";
  dohStatus?: number;
  rcode?: number;
  sleeps?: number[];
} = {}): DomainDeps {
  let rotated = false;
  const answer = (records: readonly DnsRecord[]) =>
    Response.json({
      Status: 0,
      Answer: records.map(({ name, type, ttl, data }) => ({ name, type, TTL: ttl, data })),
    });
  return {
    fetch: async (input, init) => {
      const url = new URL(String(input));
      const site = url.hostname === "hse.nalinor.dev";
      if (overrides.offline === (site ? "head" : "doh")) throw new DOMException("", "TimeoutError");
      if (!site && overrides.dohStatus) return new Response(null, { status: overrides.dohStatus });
      if (!site && overrides.rcode) return Response.json({ Status: overrides.rcode });
      if (site) {
        expect(init?.method).toBe("HEAD");
        return new Response(null, { status: overrides.headStatus ?? 200, headers: { server: overrides.server ?? "GitHub.com" } });
      }
      const name = url.searchParams.get("name");
      const type = url.searchParams.get("type");
      if (name === "hse.nalinor.dev" && type === "A") return answer(overrides.host ?? goodHost);
      if (name === "nalinor.dev" && type === "NS") {
        return answer(
          (overrides.ns ?? ["howard.ns.cloudflare.com.", "raegan.ns.cloudflare.com."]).map((data) => ({
            name: "nalinor.dev.",
            type: 2,
            ttl: 21600,
            data,
          })),
        );
      }
      if (name === "nalinor.dev" && type === "DS") {
        return answer((overrides.ds ?? [expectedDs]).map((data) => ({ name: "nalinor.dev.", type: 43, ttl: 1800, data })));
      }
      return new Response(null, { status: 404 });
    },
    authoritative: async () => {
      if (overrides.authoritative === "fail") throw new Error("connect ECONNREFUSED");
      return { aa: true, rcode: 0, records: [{ ...goodHost[0]!, ttl: overrides.ttl ?? 300 }] };
    },
    certificate: async (host) => {
      if (overrides.offline === "tls") throw Object.assign(new Error("connect"), { code: "ECONNRESET" });
      if (overrides.rotateOnce && host === "185.199.110.153" && !rotated) {
        rotated = true;
        return { ...goodCert, fingerprint256: "AA:BB" };
      }
      return host === "185.199.110.153" ? { ...goodCert, ...overrides.certificate } : goodCert;
    },
    sleep: async (ms) => {
      overrides.sleeps?.push(ms);
    },
  };
}

test("passes the full domain check on a good configuration", async () => {
  const report = await checkDomain(fakes({
    ds: [expectedDs.toLowerCase()],
    host: [{ ...goodHost[0]!, name: "HSE.nalinor.dev", data: "IAMNALINOR.github.io" }, goodHost[1]!],
  }));
  expect(report.discrepancies).toEqual([]);
  expect(report.warnings).toEqual([]);
  expect(report.fingerprints).toEqual([fingerprint.replaceAll(":", "").toLowerCase()]);
  expect(report.authoritative.map(({ ttl }) => ttl)).toEqual([300, 300]);
  expect(report.certificates).toHaveLength(5);
});

for (const [name, overrides, fragment] of [
  ["a missing CNAME", { host: [goodHost[1]!] }, "CNAME"],
  ["a missing address", { host: [goodHost[0]!] }, "no A records"],
  ["an extra nameserver", { ns: ["howard.ns.cloudflare.com.", "raegan.ns.cloudflare.com.", "ns.evil.test."] }, "NS"],
  ["an invalid chain", { certificate: { authorized: false } }, "chain validation failed"],
  ["an extra certificate name", { certificate: { subjectAltName: "DNS:hse.nalinor.dev, DNS:other.test" } }, "SAN"],
  ["a wrong CNAME", { host: [{ ...goodHost[0]!, data: "evil.github.io." }, goodHost[1]!] }, "CNAME"],
  ["a foreign address", { host: [goodHost[0]!, { ...goodHost[1]!, data: "185.199.112.153" }] }, "outside"],
  ["a wrong NS", { ns: ["ns1.evil.test.", "raegan.ns.cloudflare.com."] }, "NS"],
  ["an extra DS", { ds: [expectedDs, "1 13 2 AA"] }, "DS"],
  ["a missing DS", { ds: [] }, "DS"],
  ["a wrong DS", { ds: [expectedDs.replace("6D99", "0000")] }, "DS"],
  ["a wildcard certificate", { certificate: { subjectAltName: "DNS:*.nalinor.dev" } }, "wildcard"],
  ["another certificate from another issuer", { certificate: { fingerprint256: "AA:BB", issuerOrganization: "Evil CA" } }, "Evil CA"],
  ["NXDOMAIN", { rcode: 3 }, "RCODE 3"],
  ["a Cloudflare server header", { server: "cloudflare" }, "Cloudflare"],
] as const) {
  test(`fails the domain check on ${name}`, async () => {
    const report = await checkDomain(fakes(overrides));
    expect(report.discrepancies.join("\n")).toContain(fragment);
  });
}

test("distinguishes proxy addresses from unrelated DNS discrepancies", async () => {
  for (const data of ["104.21.3.4", "172.67.1.1", "188.114.97.3", "162.159.1.1", "104.15.255.255"]) {
    const report = await checkDomain(fakes({ host: [{ ...goodHost[1]!, name: "hse.nalinor.dev.", data }] }));
    expect(report.discrepancies.join()).toContain(data === "104.15.255.255" ? "outside" : "Cloudflare");
  }
});

test("TTL is informational and only authoritative answers can contradict the target", async () => {
  const deps = fakes({ ttl: 3600 });
  const result = await checkDomain(deps);
  expect(result.discrepancies).toEqual([]);
  expect(result.authoritative[0]?.ttl).toBe(3600);
  const fallback = await checkDomain(fakes({
    authoritative: "fail", host: [{ ...goodHost[0]!, ttl: 3600 }, goodHost[1]!],
  }));
  expect(fallback.discrepancies).toEqual([]);
  expect(fallback.warnings).not.toEqual([]);
  for (const aa of [false, true]) {
    const report = await checkDomain({ ...deps, authoritative: async (name) =>
      name.startsWith("howard") ? { aa, rcode: 0, records: [{ ...goodHost[0]!, ttl: 267, data: "other.example." }] }
        : deps.authoritative(name, "hse.nalinor.dev", 5) });
    expect(report.authoritative[0]).toMatchObject({ aa, ttl: 267, target: "other.example." });
    expect(report.discrepancies.length).toBe(aa ? 1 : 0);
    if (!aa) expect(report.warnings.join()).toContain("AA=false");
  }
});

test("zero TLS replies is unverified, not a match or a discrepancy", async () => {
  const report = await checkDomain(fakes({ offline: "tls" }));
  expect(report.tlsStatus).toBe("unverified");
  expect(report.discrepancies).toEqual([]);
  expect(report.tlsSeries[0]?.failures).toHaveLength(5);
});

test("a successful retry cannot erase an invalid first certificate", async () => {
  let calls = 0;
  const report = await checkDomain({ ...fakes(), certificate: async () =>
    calls++ === 0 ? { ...goodCert, authorized: false, fingerprint256: "AA:BB" } : goodCert });
  expect(report.tlsStatus).toBe("mismatch");
  expect(report.discrepancies.join()).toContain("chain");
  expect(report.tlsSeries.map(s => s.certificates.length)).toEqual([5, 5]);
  expect(report.tlsSeries[1]?.discrepancies).toEqual([]);
  expect(report.fingerprints).not.toContain("aabb");
});

for (const [name, offline] of [
  ["all DoH resolvers are", "doh"],
  ["the home page is", "head"],
] as const) {
  test(`only warns when ${name} unreachable`, async () => {
    const report = await checkDomain(fakes({ offline }));
    expect(report.discrepancies).toEqual([]);
    expect(report.warnings).not.toEqual([]);
  });
}

test("temporary home page failures do not imply a hosting mismatch", async () => {
  for (const headStatus of [408, 429, 500, 502, 503, 504]) {
    const report = await checkDomain(fakes({ headStatus }));
    expect(report.discrepancies).toEqual([]);
    expect(report.warnings.join(" ")).toContain(`HTTP ${headStatus}`);
  }
  const proxy = await checkDomain(fakes({ headStatus: 503, server: "cloudflare" }));
  expect(proxy.discrepancies.join(" ")).toContain("Cloudflare");
});

test("only warns when DoH answers with an HTTP error or SERVFAIL", async () => {
  for (const overrides of [{ dohStatus: 503 }, { rcode: 2 }]) {
    const report = await checkDomain(fakes(overrides));
    expect(report.discrepancies).toEqual([]);
    expect(report.warnings).not.toEqual([]);
  }
});

test("rechecks certificates after a pause and warns on two valid Let's Encrypt certificates", async () => {
  const sleeps: number[] = [];
  const settled = await checkDomain(fakes({ rotateOnce: true, sleeps }));
  expect(settled.discrepancies).toEqual([]);
  expect(settled.warnings).toEqual([]);
  expect(Math.max(...sleeps)).toBeGreaterThanOrEqual(30_000);
  const rotation = await checkDomain(fakes({ certificate: { fingerprint256: "AA:BB" } }));
  expect(rotation.tlsStatus).toBe("verified");
  expect(rotation.discrepancies).toEqual([]);
  expect(rotation.warnings.join()).toContain("aabb");
  expect(rotation.fingerprints).toContain("aabb");
});
