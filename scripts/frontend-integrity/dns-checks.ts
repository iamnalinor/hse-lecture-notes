import { Buffer } from "node:buffer";
import { resolve4 } from "node:dns/promises";
import { connect as tcpConnect } from "node:net";
import { connect as tlsConnect } from "node:tls";

import { origin } from "./deployment.ts";
import { boundedRead, networkReason } from "./site-fetch.ts";

const host = "hse.nalinor.dev";
const zone = "nalinor.dev";
const pagesTarget = "iamnalinor.github.io.";
export const githubPagesIps = ["185.199.108.153", "185.199.109.153", "185.199.110.153", "185.199.111.153"];
export const expectedNs = ["howard.ns.cloudflare.com.", "raegan.ns.cloudflare.com."];
export const expectedDs =
  "2371 13 2 6D9918604432CBB625ADA14CF391E9103929649B704ED17CBB06C538A0682824";
/** Beeline home broadband pool (RIPE: BEELINE-BROADBAND), the view of a Russian student. */
export const russianSubnet = "95.24.0.0/24";

// https://www.cloudflare.com/ips-v4/
const cloudflareRanges = [
  "173.245.48.0/20",
  "103.21.244.0/22",
  "103.22.200.0/22",
  "103.31.4.0/22",
  "141.101.64.0/18",
  "108.162.192.0/18",
  "190.93.240.0/20",
  "188.114.96.0/20",
  "197.234.240.0/22",
  "198.41.128.0/17",
  "162.158.0.0/15",
  "104.16.0.0/13",
  "104.24.0.0/14",
  "172.64.0.0/13",
  "131.0.72.0/22",
];

export type DnsRecord = { name: string; type: number; ttl: number; data: string };
export type PeerCertificate = {
  fingerprint256: string;
  issuerOrganization: string | undefined;
  subjectAltName: string | undefined;
  authorized: boolean;
};
export type AuthoritativeAnswer = { aa: boolean; rcode: number; records: DnsRecord[] };
export type DomainDeps = {
  fetch: (input: string, init?: RequestInit) => Promise<Response>;
  /** Asks the named authoritative nameserver directly over TCP. */
  authoritative: (nameserver: string, name: string, type: number) => Promise<AuthoritativeAnswer>;
  certificate: (address: string, servername: string) => Promise<PeerCertificate>;
  sleep: (ms: number) => Promise<unknown>;
};

const fqdn = (name: string) => name.toLowerCase().replace(/\.?$/u, ".");

function ipv4(ip: string) {
  const parts = ip.split(".");
  if (parts.length !== 4 || parts.some((part) => !/^\d{1,3}$/u.test(part) || Number(part) > 255))
    return null;
  return parts.reduce((value, part) => value * 256 + Number(part), 0);
}

export function isCloudflareIp(ip: string) {
  const value = ipv4(ip);
  if (value === null) return false;
  return cloudflareRanges.some((range) => {
    const [base, bits] = range.split("/");
    const size = 2 ** (32 - Number(bits));
    const start = ipv4(base!)!;
    return value >= start && value < start + size;
  });
}

export function normalizeFingerprint(value: string) {
  return value.replace(/[^a-f0-9]/giu, "").toLowerCase();
}

/** CNAME and A answers for hse.nalinor.dev from any resolver view. */
export function hostRecords(source: string, records: DnsRecord[]) {
  const discrepancies: string[] = [];
  const prefix = `DNS ${host} (${source})`;
  const aliases = records.filter((record) => record.type === 5 && fqdn(record.name) === host + ".");
  const addresses = records.filter((record) => record.type === 1).map((record) => record.data);
  if (aliases.length !== 1 || fqdn(aliases[0]!.data) !== pagesTarget) {
    discrepancies.push(
      `${prefix} — CNAME ${aliases.map((record) => record.data).join(", ") || "отсутствует"}, ожидался ${pagesTarget}`,
    );
  }
  if (addresses.length === 0) discrepancies.push(`${prefix} — нет A-записей`);
  for (const address of addresses) {
    if (isCloudflareIp(address)) {
      discrepancies.push(`${prefix} — адрес ${address} принадлежит Cloudflare: включено проксирование`);
    } else if (!githubPagesIps.includes(address)) {
      discrepancies.push(`${prefix} — адрес ${address} не входит в адреса GitHub Pages`);
    }
  }
  return { discrepancies, addresses, cnameTtl: aliases[0]?.ttl ?? null };
}

export function nsRecords(source: string, records: DnsRecord[]) {
  const names = records
    .filter((record) => record.type === 2)
    .map((record) => fqdn(record.data))
    .sort();
  return names.join() === expectedNs.join()
    ? []
    : [`DNS ${zone} (${source}) — NS ${names.join(", ") || "отсутствуют"}, ожидались ${expectedNs.join(" и ")}`];
}

export function dsRecords(source: string, records: DnsRecord[]) {
  const values = records
    .filter((record) => record.type === 43)
    .map((record) => record.data.trim().split(/\s+/u).join(" ").toUpperCase());
  return values.length === 1 && values[0] === expectedDs
    ? []
    : [`DNS ${zone} (${source}) — DS ${values.join("; ") || "отсутствует"}, ожидался ${expectedDs}`];
}

export function authoritativeRecords(nameserver: string, answer: AuthoritativeAnswer) {
  const prefix = `DNS ${host} (${nameserver})`;
  const discrepancies: string[] = [];
  const warnings: string[] = [];
  const aliases = answer.records.filter(({ type }) => type === 5);
  const alias = aliases[0];
  const target = alias ? fqdn(alias.data) : null;
  const ttl = alias?.ttl ?? null;
  if (!answer.aa || (answer.rcode !== 0 && answer.rcode !== 3)) {
    warnings.push(`${prefix} — не удалось подтвердить запись (AA=${answer.aa}, RCODE ${answer.rcode})`);
    return { ttl, target, discrepancies, warnings };
  }
  if (
    answer.rcode !== 0 ||
    answer.records.length !== 1 ||
    aliases.length !== 1 ||
    fqdn(aliases[0]!.name) !== host + "." ||
    target !== pagesTarget
  ) {
    discrepancies.push(`${prefix} — ожидалась единственная запись CNAME ${pagesTarget}`);
  }
  return { ttl, target, discrepancies, warnings };
}

/** Problems that make a certificate unacceptable for the site regardless of its fingerprint. */
export function certificateProblems(target: string, cert: PeerCertificate) {
  const prefix = `TLS ${target}`;
  const problems: string[] = [];
  if (!cert.authorized) problems.push(`${prefix} — сертификат не прошёл проверку цепочки`);
  if (cert.issuerOrganization !== "Let's Encrypt") {
    problems.push(`${prefix} — издатель ${cert.issuerOrganization ?? "не указан"}, ожидался Let's Encrypt`);
  }
  if (cert.subjectAltName?.includes("*.")) {
    problems.push(`${prefix} — wildcard-сертификат ${cert.subjectAltName}, ожидался только DNS:${host}`);
  } else if (cert.subjectAltName !== `DNS:${host}`) {
    problems.push(`${prefix} — SAN ${cert.subjectAltName ?? "отсутствует"}, ожидался только DNS:${host}`);
  }
  return problems;
}

/** Every certificate must be a valid Let's Encrypt one for exactly the host. Two such
 * certificates at once happen while Pages rolls out a renewal: that is only a warning. */
export function compareCertificates(certificates: { target: string; cert: PeerCertificate }[]) {
  const discrepancies: string[] = [];
  const valid = new Map<string, string[]>();
  for (const { target, cert } of certificates) {
    const problems = certificateProblems(target, cert);
    discrepancies.push(...problems);
    if (problems.length > 0) continue;
    const fingerprint = normalizeFingerprint(cert.fingerprint256);
    valid.set(fingerprint, [...(valid.get(fingerprint) ?? []), target]);
  }
  const warnings =
    valid.size > 1
      ? [
          `TLS ${host} — адреса отдают разные действующие сертификаты Let's Encrypt (вероятно, обновление): ${[
            ...valid,
          ]
            .map(([fingerprint, targets]) => `${fingerprint} (${targets.join(", ")})`)
            .join("; ")}`,
        ]
      : [];
  return { fingerprints: [...valid.keys()], discrepancies, warnings };
}

export function encodeQuery(id: number, name: string, type: number) {
  const header = Buffer.alloc(12);
  header.writeUInt16BE(id, 0);
  header.writeUInt16BE(1, 4);
  const labels = name
    .replace(/\.$/u, "")
    .split(".")
    .map((label) => Buffer.concat([Buffer.from([label.length]), Buffer.from(label, "ascii")]));
  const tail = Buffer.alloc(5);
  tail.writeUInt16BE(type, 1);
  tail.writeUInt16BE(1, 3);
  return Buffer.concat([header, ...labels, tail]);
}

function readName(message: Buffer, start: number) {
  const labels: string[] = [];
  let offset = start;
  let next: number | null = null;
  for (let jumps = 0; ; ) {
    const length = message.readUInt8(offset);
    if ((length & 0xc0) === 0xc0) {
      if (++jumps > 32) throw new RangeError("DNS name compression loop");
      next ??= offset + 2;
      offset = ((length & 0x3f) << 8) | message.readUInt8(offset + 1);
    } else if (length === 0) {
      return { name: labels.join(".") + ".", next: next ?? offset + 1 };
    } else {
      if (offset + 1 + length > message.length) throw new RangeError("DNS label out of range");
      labels.push(message.toString("ascii", offset + 1, offset + 1 + length).toLowerCase());
      offset += 1 + length;
    }
  }
}

export function decodeResponse(message: Buffer, id: number): AuthoritativeAnswer {
  if (message.readUInt16BE(0) !== id) throw new Error("DNS response ID mismatch");
  const flags = message.readUInt16BE(2);
  const questions = message.readUInt16BE(4);
  const answers = message.readUInt16BE(6);
  let offset = 12;
  for (let index = 0; index < questions; index++) offset = readName(message, offset).next + 4;
  const records: DnsRecord[] = [];
  for (let index = 0; index < answers; index++) {
    const owner = readName(message, offset);
    offset = owner.next;
    const type = message.readUInt16BE(offset);
    const ttl = message.readUInt32BE(offset + 4);
    const length = message.readUInt16BE(offset + 8);
    const rdata = offset + 10;
    if (rdata + length > message.length) throw new RangeError("DNS record out of range");
    const data =
      type === 5
        ? readName(message, rdata).name
        : type === 1 && length === 4
          ? [...message.subarray(rdata, rdata + 4)].join(".")
          : message.toString("hex", rdata, rdata + length);
    records.push({ name: owner.name, type, ttl, data });
    offset = rdata + length;
  }
  return { aa: (flags & 0x0400) !== 0, rcode: flags & 0x000f, records };
}

async function queryTcp(server: string, name: string, type: number): Promise<AuthoritativeAnswer> {
  const id = crypto.getRandomValues(new Uint16Array(1))[0]!;
  const query = encodeQuery(id, name, type);
  const message = await new Promise<Buffer>((resolve, reject) => {
    const socket = tcpConnect({ host: server, port: 53 });
    let received = Buffer.alloc(0);
    socket.setTimeout(5_000, () => socket.destroy(new DOMException("", "TimeoutError")));
    socket.on("connect", () => {
      const length = Buffer.alloc(2);
      length.writeUInt16BE(query.length);
      socket.write(Buffer.concat([length, query]));
    });
    socket.on("data", (chunk: Buffer) => {
      received = Buffer.concat([received, chunk]);
      if (received.length >= 2 && received.length >= 2 + received.readUInt16BE(0)) {
        resolve(received.subarray(2, 2 + received.readUInt16BE(0)));
        socket.end();
      }
    });
    socket.on("error", reject);
    socket.on("close", () => reject(new Error("DNS connection closed")));
  });
  return decodeResponse(message, id);
}

async function authoritative(nameserver: string, name: string, type: number) {
  const [address] = await resolve4(nameserver);
  if (!address) throw new Error(`no address for ${nameserver}`);
  return queryTcp(address, name, type);
}

function certificate(address: string, servername: string) {
  return new Promise<PeerCertificate>((resolve, reject) => {
    const socket = tlsConnect(
      { host: address, port: 443, servername, ALPNProtocols: ["http/1.1"], rejectUnauthorized: false },
      () => {
        const peer = socket.getPeerCertificate();
        const issuer = peer.issuer?.O;
        resolve({
          fingerprint256: peer.fingerprint256 ?? "",
          issuerOrganization: Array.isArray(issuer) ? issuer.join(", ") : issuer,
          subjectAltName: peer.subjectaltname,
          authorized: socket.authorized,
        });
        socket.end();
      },
    );
    socket.setTimeout(10_000, () => socket.destroy(new DOMException("", "TimeoutError")));
    socket.on("error", reject);
  });
}

const defaults: DomainDeps = { fetch, authoritative, certificate, sleep: Bun.sleep };

async function retry<T>(deps: DomainDeps, operation: () => Promise<T>) {
  try {
    return await operation();
  } catch {
    await deps.sleep(2_000);
    return operation();
  }
}

const resolvers = {
  "dns.google": "https://dns.google/resolve",
  "cloudflare-dns.com": "https://cloudflare-dns.com/dns-query",
};

async function doh(deps: DomainDeps, base: string, name: string, type: string, extra = "") {
  const url = `${base}?name=${name}&type=${type}${extra}`;
  const response = await deps.fetch(url, {
    headers: { accept: "application/dns-json" },
    redirect: "manual",
    signal: AbortSignal.timeout(10_000),
  });
  if (response.status !== 200) {
    await response.body?.cancel().catch(() => undefined);
    throw new Error(`HTTP ${response.status}`);
  }
  const body = JSON.parse((await boundedRead(response, 64 * 1024, true)).bytes.toString("utf8")) as {
    Status: number;
    Answer?: { name: string; type: number; TTL: number; data: string }[];
  };
  if (body.Status !== 0) throw new Error(`RCODE ${body.Status}`);
  return (body.Answer ?? []).map(({ name, type, TTL, data }) => ({ name, type, ttl: TTL, data }));
}

export type DomainReport = Awaited<ReturnType<typeof checkDomain>>;

/** DNS, nameserver, DNSSEC, TTL and TLS checks of hse.nalinor.dev. Never throws. An answer
 * that contradicts the expected state is a discrepancy; a resolver, address or page that could
 * not be reached is only a warning, since the file checks fail anyway when the site is down. */
export async function checkDomain(overrides: Partial<DomainDeps> = {}) {
  const deps = { ...defaults, ...overrides };
  const discrepancies: string[] = [];
  const warnings: string[] = [];
  const views: { source: string; query: string; records: DnsRecord[] }[] = [];
  const cnameTtls: number[] = [];

  const queries: [string, string, string, string, string, (records: DnsRecord[]) => string[]][] = [];
  for (const [source, base] of Object.entries(resolvers)) {
    queries.push(
      [source, base, host, "A", "", (records) => {
        const result = hostRecords(source, records);
        if (result.cnameTtl !== null) cnameTtls.push(result.cnameTtl);
        return result.discrepancies;
      }],
      [source, base, zone, "NS", "", (records) => nsRecords(source, records)],
      [source, base, zone, "DS", "", (records) => dsRecords(source, records)],
    );
  }
  const ecs = `dns.google, ECS ${russianSubnet}`;
  queries.push([
    ecs,
    resolvers["dns.google"],
    host,
    "A",
    `&edns_client_subnet=${russianSubnet}`,
    (records) => {
      const result = hostRecords(ecs, records);
      if (result.cnameTtl !== null) cnameTtls.push(result.cnameTtl);
      return result.discrepancies;
    },
  ]);
  await Promise.all(
    queries.map(async ([source, base, name, type, extra, evaluate]) => {
      try {
        const records = await retry(deps, () => doh(deps, base, name, type, extra));
        views.push({ source, query: `${name} ${type}`, records });
        discrepancies.push(...evaluate(records));
      } catch (error) {
        const reason =
          error instanceof Error && /^(?:HTTP|RCODE) /u.test(error.message) ? error.message : networkReason(error);
        // NXDOMAIN contradicts the expected records; other failures only leave the view unchecked.
        if (reason === "RCODE 3") discrepancies.push(`DNS ${name} ${type} (${source}) — ${reason}`);
        else warnings.push(`DNS ${name} ${type} (${source}) — не удалось проверить: ${reason}`);
      }
    }),
  );

  // Both authoritative servers must independently name the same Pages target.
  // Cache lifetimes can vary, including during normal DNS updates.
  const authority: { server: string; ttl: number | null; aa: boolean | null; target: string | null }[] = [];
  for (const server of expectedNs) {
    const name = server.slice(0, -1);
    try {
      const answer = await retry(deps, () => deps.authoritative(name, host, 5));
      const result = authoritativeRecords(name, answer);
      authority.push({ server: name, ttl: result.ttl, target: result.target, aa: answer.aa });
      warnings.push(...result.warnings);
      discrepancies.push(...result.discrepancies);
    } catch (error) {
      authority.push({ server: name, ttl: null, target: null, aa: null });
      warnings.push(`DNS ${host} (${name}) — авторитативный сервер недоступен: ${networkReason(error)}`);
    }
  }
  const cnameTtl = cnameTtls.length > 0 ? Math.max(...cnameTtls) : null;

  const collect = async () => {
    const utc = new Date().toISOString();
    const certificates: ({ target: string } & PeerCertificate)[] = [];
    const failures: string[] = [];
    for (const target of [host, ...githubPagesIps]) {
      try {
        certificates.push({ target, ...(await retry(deps, () => deps.certificate(target, host))) });
      } catch (error) {
        failures.push(`TLS ${target} — не удалось проверить: ${networkReason(error)}`);
      }
    }
    const result = compareCertificates(certificates.map(({ target, ...cert }) => ({ target, cert })));
    discrepancies.push(...result.discrepancies);
    warnings.push(...failures);
    return { utc, certificates, failures, ...result };
  };
  const first = await collect();
  const tlsSeries = [first];
  if (new Set(first.certificates.map(({ fingerprint256 }) => normalizeFingerprint(fingerprint256))).size > 1) {
    await deps.sleep(45_000);
    tlsSeries.push(await collect());
  }
  warnings.push(...tlsSeries.at(-1)!.warnings);
  const certificates = tlsSeries.flatMap((series) => series.certificates);
  const fingerprints = [...new Set(tlsSeries.flatMap((series) => series.fingerprints))];
  const tlsStatus = tlsSeries.some((series) => series.discrepancies.length)
    ? "mismatch"
    : certificates.length ? "verified" : "unverified";

  let server: string | null = null;
  try {
    const response = await retry(deps, () =>
      deps.fetch(origin + "/", {
        method: "HEAD",
        headers: { "Cache-Control": "no-cache" },
        redirect: "manual",
        signal: AbortSignal.timeout(15_000),
      }),
    );
    server = response.headers.get("server");
    if (response.status === 408 || response.status === 504) {
      warnings.push(`HTTP ${origin}/ — не удалось проверить: HTTP ${response.status}`);
    } else if (server?.toLowerCase() === "cloudflare" || response.headers.has("cf-ray")) {
      discrepancies.push(`HTTP ${origin}/ — ответ прошёл через прокси Cloudflare`);
    } else if (response.status !== 200 || server !== "GitHub.com") {
      discrepancies.push(
        `HTTP ${origin}/ — HTTP ${response.status}, заголовок server ${server ?? "отсутствует"}, ожидался GitHub.com`,
      );
    }
  } catch (error) {
    warnings.push(`HTTP ${origin}/ — не удалось проверить: ${networkReason(error)}`);
  }

  return {
    views,
    authoritative: authority,
    cnameTtl,
    certificates,
    tlsSeries,
    tlsStatus,
    fingerprints,
    server,
    discrepancies: [...new Set(discrepancies)],
    warnings: [...new Set(warnings)],
  };
}
