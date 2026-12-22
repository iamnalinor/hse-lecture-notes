import type { AuthoritativeAnswer, DnsRecord, PeerCertificate } from "./dns-transport.ts";

import networks from "./networks.json";

export const host = "hse.nalinor.dev";
export const zone = "nalinor.dev";
const pagesTarget = "iamnalinor.github.io.";
export const githubPagesIps = networks.githubPagesIps;
export const expectedNs = ["howard.ns.cloudflare.com.", "raegan.ns.cloudflare.com."];
export const expectedDs =
  "2371 13 2 6D9918604432CBB625ADA14CF391E9103929649B704ED17CBB06C538A0682824";
/** Beeline home broadband pool (RIPE: BEELINE-BROADBAND), the view of a Russian student. */
export const russianSubnet = networks.russianSubnet;

// https://www.cloudflare.com/ips-v4/
const cloudflareRanges = networks.cloudflareRanges;

const display = (value: string) => (value === "" ? "missing" : value);
const fqdn = (name: string) => name.toLowerCase().replace(/\.?$/u, ".");

function ipv4(ip: string) {
  const parts = ip.split(".");
  return parts.length !== 4 || parts.some((part) => !/^\d{1,3}$/u.test(part) || Number(part) > 255)
    ? null
    : parts.reduce((value, part) => value * 256 + Number(part), 0);
}

function isCloudflareIp(ip: string) {
  const value = ipv4(ip);
  if (value === null) {
    return false;
  }
  return cloudflareRanges.some((range) => {
    const [base = "", bits] = range.split("/", 2);
    const size = 2 ** (32 - Number(bits));
    const start = ipv4(base);
    return start !== null && value >= start && value < start + size;
  });
}

export function normalizeFingerprint(value: string): string {
  return value.replaceAll(/[^a-f0-9]/giu, "").toLowerCase();
}

const isPagesAlias = (aliases: DnsRecord[]) =>
  aliases.length === 1 && fqdn(aliases[0]?.data ?? "") === pagesTarget;
// A recursive probe can return flattened Pages addresses without the alias.
function hasOnlyPagesAddresses(records: DnsRecord[]) {
  return (
    records.length > 0 &&
    records.every(
      (record) =>
        record.type === 1 &&
        fqdn(record.name) === `${host}.` &&
        githubPagesIps.includes(record.data),
    )
  );
}

/** CNAME and A answers for hse.nalinor.dev from any resolver view. */
export function hostRecords(
  source: string,
  records: DnsRecord[],
  warnMissingAlias?: (message: string) => void,
): { discrepancies: string[]; addresses: string[]; cnameTtl: null | number } {
  const discrepancies: string[] = [];
  const prefix = `DNS ${host} (${source})`;
  const aliases = records.filter((record) => record.type === 5 && fqdn(record.name) === `${host}.`);
  const addresses = records.filter((record) => record.type === 1).map((record) => record.data);
  if (warnMissingAlias !== undefined && hasOnlyPagesAddresses(records)) {
    warnMissingAlias(`${prefix} — CNAME missing, all addresses belong to GitHub Pages`);
  } else if (!isPagesAlias(aliases)) {
    discrepancies.push(
      `${prefix} — CNAME ${display(aliases.map((record) => record.data).join(", "))}, expected ${pagesTarget}`,
    );
  }
  if (addresses.length === 0) {
    discrepancies.push(`${prefix} — no A records`);
  }
  for (const address of addresses) {
    if (isCloudflareIp(address)) {
      discrepancies.push(`${prefix} — ${address} belongs to Cloudflare, proxying is enabled`);
    } else if (!githubPagesIps.includes(address)) {
      discrepancies.push(`${prefix} — ${address} is outside the GitHub Pages address range`);
    }
  }
  return { discrepancies, addresses, cnameTtl: aliases[0]?.ttl ?? null };
}

export function nsRecords(source: string, records: DnsRecord[]): string[] {
  const names = records
    .filter((record) => record.type === 2)
    .map((record) => fqdn(record.data))
    .toSorted((a, b) => a.localeCompare(b));
  return names.join(",") === expectedNs.join(",")
    ? []
    : [
        `DNS ${zone} (${source}) — NS ${display(names.join(", "))}, expected ${expectedNs.join(" and ")}`,
      ];
}

export function dsRecords(source: string, records: DnsRecord[]): string[] {
  const values = records
    .filter((record) => record.type === 43)
    .map((record) => record.data.trim().replaceAll(/\s+/gu, " ").toUpperCase());
  return values.length === 1 && values[0] === expectedDs
    ? []
    : [`DNS ${zone} (${source}) — DS ${display(values.join("; "))}, expected ${expectedDs}`];
}

const isHost = (record?: DnsRecord) => record !== undefined && fqdn(record.name) === `${host}.`;
export function authoritativeRecords(
  nameserver: string,
  answer: AuthoritativeAnswer,
): { ttl: null | number; target: null | string; discrepancies: string[]; warnings: string[] } {
  const prefix = `DNS ${host} (${nameserver})`;
  const discrepancies: string[] = [];
  const warnings: string[] = [];
  const alias = answer.records.find(({ type }) => type === 5);

  const target = alias === undefined ? null : fqdn(alias.data);
  const ttl = alias?.ttl ?? null;
  if (!answer.aa || ![0, 3].includes(answer.rcode)) {
    warnings.push(`${prefix} — could not confirm record (AA=${answer.aa}, RCODE ${answer.rcode})`);
    return { ttl, target, discrepancies, warnings };
  }
  if (
    target !== pagesTarget ||
    answer.rcode !== 0 ||
    answer.records.length !== 1 ||
    !isHost(alias)
  ) {
    discrepancies.push(`${prefix} — expected a single CNAME record pointing to ${pagesTarget}`);
  }
  return { ttl, target, discrepancies, warnings };
}

/** Problems that make a certificate unacceptable for the site regardless of its fingerprint. */
function certificateProblems(target: string, cert: PeerCertificate) {
  const prefix = `TLS ${target}`;
  const problems: string[] = [];
  if (!cert.authorized) {
    problems.push(`${prefix} — certificate chain validation failed`);
  }
  if (cert.issuerOrganization !== "Let's Encrypt") {
    problems.push(
      `${prefix} — issuer ${cert.issuerOrganization ?? "missing"}, expected Let's Encrypt`,
    );
  }
  if (cert.subjectAltName?.includes("*.") === true) {
    problems.push(
      `${prefix} — wildcard certificate ${cert.subjectAltName}, expected only DNS:${host}`,
    );
  } else if (cert.subjectAltName !== `DNS:${host}`) {
    problems.push(`${prefix} — SAN ${cert.subjectAltName ?? "missing"}, expected only DNS:${host}`);
  }
  return problems;
}

/** Every certificate must be a valid Let's Encrypt one for exactly the host. Two such
certificates at once happen while Pages rolls out a renewal: that is only a warning. */
export function compareCertificates(certificates: { target: string; cert: PeerCertificate }[]): {
  fingerprints: string[];
  discrepancies: string[];
  warnings: string[];
} {
  const discrepancies: string[] = [];
  const valid = new Map<string, string[]>();
  for (const { target, cert } of certificates) {
    const problems = certificateProblems(target, cert);
    discrepancies.push(...problems);
    if (problems.length > 0) {
      continue;
    }
    const fingerprint = normalizeFingerprint(cert.fingerprint256);
    valid.set(fingerprint, [...(valid.get(fingerprint) ?? []), target]);
  }
  const warnings =
    valid.size > 1
      ? [
          `TLS ${host} — addresses serve different valid Let's Encrypt certificates (possibly rotating): ${[
            ...valid,
          ]
            .map(([fingerprint, targets]) => `${fingerprint} (${targets.join(", ")})`)
            .join("; ")}`,
        ]
      : [];
  return { fingerprints: [...valid.keys()], discrepancies, warnings };
}
