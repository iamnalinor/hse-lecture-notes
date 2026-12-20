import { expect, test } from "bun:test";
import { Buffer } from "node:buffer";

import {
  checkDomain,
  compareCertificates,
  decodeResponse,
  dsRecords,
  encodeQuery,
  expectedDs,
  hostRecords,
  isCloudflareIp,
  nsRecords,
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

test("accepts the GitHub Pages CNAME and addresses", () => {
  const result = hostRecords("dns.google", goodHost);
  expect(result.discrepancies).toEqual([]);
  expect(result.cnameTtl).toBe(300);
  expect(hostRecords("cloudflare-dns.com", [
    { ...goodHost[0]!, name: "HSE.nalinor.dev", data: "IAMNALINOR.github.io" },
    goodHost[1]!,
  ]).discrepancies).toEqual([]);
});

test("rejects a foreign CNAME, a missing CNAME and addresses outside GitHub Pages", () => {
  expect(
    hostRecords("dns.google", [{ ...goodHost[0]!, data: "evil.github.io." }, goodHost[1]!])
      .discrepancies,
  ).not.toEqual([]);
  expect(hostRecords("dns.google", [goodHost[1]!]).discrepancies).not.toEqual([]);
  expect(hostRecords("dns.google", [goodHost[0]!]).discrepancies).not.toEqual([]);
  expect(
    hostRecords("dns.google", [goodHost[0]!, { ...goodHost[1]!, data: "185.199.112.153" }])
      .discrepancies,
  ).not.toEqual([]);
});

test("raises the proxy alarm for Cloudflare addresses", () => {
  for (const ip of ["104.21.3.4", "172.67.1.1", "188.114.97.3", "162.159.1.1"]) {
    expect(isCloudflareIp(ip)).toBe(true);
    const result = hostRecords("dns.google", [{ ...goodHost[1]!, name: "hse.nalinor.dev.", data: ip }]);
    expect(result.discrepancies.join("\n")).toContain("Cloudflare");
  }
  for (const ip of ["185.199.108.153", "8.8.8.8", "104.15.255.255"]) {
    expect(isCloudflareIp(ip)).toBe(false);
  }
});

test("requires exactly the Cloudflare nameservers and the pinned DS", () => {
  const ns = (...names: string[]) =>
    names.map((data) => ({ name: "nalinor.dev.", type: 2, ttl: 21600, data }));
  expect(nsRecords("dns.google", ns("raegan.ns.cloudflare.com.", "howard.ns.cloudflare.com"))).toEqual([]);
  expect(nsRecords("dns.google", ns("howard.ns.cloudflare.com."))).not.toEqual([]);
  expect(
    nsRecords("dns.google", ns("howard.ns.cloudflare.com.", "raegan.ns.cloudflare.com.", "ns1.evil.test.")),
  ).not.toEqual([]);
  const ds = (data: string) => [{ name: "nalinor.dev.", type: 43, ttl: 1800, data }];
  expect(dsRecords("dns.google", ds(expectedDs))).toEqual([]);
  expect(dsRecords("dns.google", ds(expectedDs.toLowerCase()))).toEqual([]);
  expect(dsRecords("dns.google", ds(expectedDs.replace("2371", "2372")))).not.toEqual([]);
  expect(dsRecords("dns.google", [...ds(expectedDs), ...ds("1 13 2 AA")])).not.toEqual([]);
  expect(dsRecords("dns.google", [])).not.toEqual([]);
});

test("rejects a wildcard certificate, a foreign issuer and a different fingerprint", () => {
  const targets = (cert: Partial<PeerCertificate>) => [
    { target: "hse.nalinor.dev", cert: goodCert },
    { target: "185.199.108.153", cert: { ...goodCert, ...cert } },
  ];
  const good = compareCertificates(targets({}));
  expect(good.discrepancies).toEqual([]);
  expect(good.fingerprints).toEqual([fingerprint.replaceAll(":", "").toLowerCase()]);
  expect(compareCertificates(targets({ subjectAltName: "DNS:*.nalinor.dev" })).discrepancies.join()).toContain(
    "wildcard",
  );
  expect(
    compareCertificates(targets({ subjectAltName: "DNS:hse.nalinor.dev, DNS:other.test" })).discrepancies,
  ).not.toEqual([]);
  expect(compareCertificates(targets({ issuerOrganization: "Cloudflare, Inc." })).discrepancies).not.toEqual([]);
  expect(compareCertificates(targets({ authorized: false })).discrepancies).not.toEqual([]);
  const other = fingerprint.replace("64:F6", "00:00");
  expect(
    compareCertificates(targets({ fingerprint256: other, issuerOrganization: "Evil CA" })).discrepancies,
  ).not.toEqual([]);
  const rotation = compareCertificates(targets({ fingerprint256: other }));
  expect(rotation.discrepancies).toEqual([]);
  expect(rotation.warnings.join()).toContain(other.replaceAll(":", "").toLowerCase());
  expect(rotation.fingerprints).toHaveLength(2);
});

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
  ds?: string;
  ttl?: number;
  authoritative?: "fail";
  certificate?: Partial<PeerCertificate>;
  rotateOnce?: boolean;
  server?: string;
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
        return new Response(null, { headers: { server: overrides.server ?? "GitHub.com" } });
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
        return answer([{ name: "nalinor.dev.", type: 43, ttl: 1800, data: overrides.ds ?? expectedDs }]);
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
  const report = await checkDomain(fakes());
  expect(report.discrepancies).toEqual([]);
  expect(report.warnings).toEqual([]);
  expect(report.fingerprints).toEqual([fingerprint.replaceAll(":", "").toLowerCase()]);
  expect(report.authoritative.map(({ ttl }) => ttl)).toEqual([300, 300]);
  expect(report.certificates).toHaveLength(5);
});

for (const [name, overrides, fragment] of [
  ["a wrong CNAME", { host: [{ ...goodHost[0]!, data: "evil.github.io." }, goodHost[1]!] }, "CNAME"],
  ["a Cloudflare address", { host: [goodHost[0]!, { ...goodHost[1]!, data: "104.21.0.1" }] }, "Cloudflare"],
  ["a wrong NS", { ns: ["ns1.evil.test.", "raegan.ns.cloudflare.com."] }, "NS"],
  ["a wrong DS", { ds: expectedDs.replace("6D99", "0000") }, "DS"],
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
