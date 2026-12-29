import { origin } from "./deployment.ts";
import {
  authoritativeRecords,
  compareCertificates,
  dsRecords,
  expectedNs,
  githubPagesIps,
  host,
  hostRecords,
  normalizeFingerprint,
  nsRecords,
  russianSubnet,
  zone,
} from "./dns-records.ts";
import {
  authoritative,
  type AuthoritativeAnswer,
  certificate,
  type DnsRecord,
  type PeerCertificate,
} from "./dns-transport.ts";
import {
  httpFailure,
  pause,
  retryNetwork,
  timeout,
  TransientError,
  transportFailure,
  verificationDeadline,
} from "./retry.ts";
import { boundedRead, cancelBody, networkReason } from "./site-fetch.ts";

export type DomainDeps = {
  fetch: (input: string, init?: RequestInit) => Promise<Response>;
  /** Asks the named authoritative nameserver directly over TCP. */
  authoritative: (nameserver: string, name: string, type: number) => Promise<AuthoritativeAnswer>;
  certificate: (address: string, servername: string) => Promise<PeerCertificate>;
  sleep: (ms: number) => Promise<unknown>;
};

const defaults: DomainDeps = { fetch, authoritative, certificate, sleep: Bun.sleep };

async function retry<T>(deps: DomainDeps, operation: () => Promise<T>) {
  try {
    return await operation();
  } catch {
    await pause(2000, deps.sleep);
    return await operation();
  }
}

const resolvers = {
  "dns.google": "https://dns.google/resolve",
  "cloudflare-dns.com": "https://cloudflare-dns.com/dns-query",
};

async function transport<T>(read: () => Promise<T>) {
  try {
    return await read();
  } catch (error) {
    throw transportFailure(networkReason(error), error);
  }
}

async function doh(deps: DomainDeps, [base, name, type, extra]: [string, string, string, string]) {
  const url = `${base}?name=${name}&type=${type}${extra}`;
  const response = await transport(
    async () =>
      await deps.fetch(url, {
        headers: { accept: "application/dns-json" },
        redirect: "manual",
        signal: timeout(10_000),
      }),
  );
  if (response.status !== 200) {
    await cancelBody(response.body);
    throw httpFailure(response, `HTTP ${response.status}`);
  }
  const result = await transport(async () => await boundedRead(response, 64 * 1024, true));
  const body = JSON.parse(result.bytes.toString("utf8")) as {
    Status: number;
    Answer?: { name: string; type: number; TTL: number; data: string }[];
  };
  if (body.Status === 2) {
    throw new TransientError("RCODE 2");
  }
  if (body.Status !== 0) {
    throw new Error(`RCODE ${body.Status}`);
  }
  return (body.Answer ?? []).map(({ name, type, TTL, data }) => ({ name, type, ttl: TTL, data }));
}

type Findings = { discrepancies: string[]; warnings: string[] };
export type DomainReport = Awaited<ReturnType<typeof inspectDomain>>;

function resolverQueries(cnameTtls: number[]) {
  const queries: [string, string, string, string, string, (records: DnsRecord[]) => string[]][] =
    [];
  for (const [source, base] of Object.entries(resolvers)) {
    queries.push(
      [
        source,
        base,
        host,
        "A",
        "",
        (records) => {
          const result = hostRecords(source, records);
          if (result.cnameTtl !== null) {
            cnameTtls.push(result.cnameTtl);
          }
          return result.discrepancies;
        },
      ],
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
      if (result.cnameTtl !== null) {
        cnameTtls.push(result.cnameTtl);
      }
      return result.discrepancies;
    },
  ]);
  return queries;
}
async function checkResolvers(deps: DomainDeps, { warnings, discrepancies }: Findings) {
  const views: { source: string; query: string; records: DnsRecord[] }[] = [];
  const cnameTtls: number[] = [];

  const queries = resolverQueries(cnameTtls);
  await Promise.all(
    queries.map(async ([source, base, name, type, extra, evaluate]) => {
      try {
        const records = await retryNetwork(
          async () => await doh(deps, [base, name, type, extra]),
          deps,
        );
        views.push({ source, query: `${name} ${type}`, records });
        discrepancies.push(...evaluate(records));
      } catch (error) {
        const reason =
          error instanceof Error && /^(?:HTTP|RCODE) /u.test(error.message)
            ? error.message
            : networkReason(error);
        // NXDOMAIN contradicts the expected records; other failures only leave the view unchecked.
        if (reason === "RCODE 3") {
          discrepancies.push(`DNS ${name} ${type} (${source}) — ${reason}`);
        } else {
          warnings.push(`DNS ${name} ${type} (${source}) — verification failed: ${reason}`);
        }
      }
    }),
  );

  return { views, cnameTtl: cnameTtls.length > 0 ? Math.max(...cnameTtls) : null };
}
async function checkAuthority(deps: DomainDeps, { warnings, discrepancies }: Findings) {
  // Both authoritative servers must independently name the same Pages target.
  // Cache lifetimes can vary, including during normal DNS updates.
  const authority: {
    server: string;
    ttl: null | number;
    aa: boolean | null;
    target: null | string;
  }[] = [];
  for (const server of expectedNs) {
    const name = server.slice(0, -1);
    try {
      const answer = await retryNetwork(
        async () => await transport(async () => await deps.authoritative(name, host, 5)),
        deps,
      );
      const result = authoritativeRecords(name, answer);
      authority.push({ server: name, ttl: result.ttl, target: result.target, aa: answer.aa });
      warnings.push(...result.warnings);
      discrepancies.push(...result.discrepancies);
    } catch (error) {
      authority.push({ server: name, ttl: null, target: null, aa: null });
      warnings.push(
        `DNS ${host} (${name}) — authoritative server unavailable: ${networkReason(error)}`,
      );
    }
  }
  return authority;
}
async function checkCertificates(deps: DomainDeps, { warnings, discrepancies }: Findings) {
  const collect = async () => {
    const utc = new Date().toISOString();
    const certificates: (PeerCertificate & { target: string })[] = [];
    const failures: string[] = [];
    for (const target of [host, ...githubPagesIps]) {
      try {
        certificates.push({
          target,
          ...(await retry(deps, async () => await deps.certificate(target, host))),
        });
      } catch (error) {
        failures.push(`TLS ${target} — verification failed: ${networkReason(error)}`);
      }
    }
    const result = compareCertificates(
      certificates.map(({ target, ...cert }) => ({ target, cert })),
    );
    discrepancies.push(...result.discrepancies);
    warnings.push(...failures);
    return { utc, certificates, failures, ...result };
  };
  const first = await collect();
  const tlsSeries = [first];
  if (
    Date.now() + 45_000 < verificationDeadline &&
    new Set(first.certificates.map(({ fingerprint256 }) => normalizeFingerprint(fingerprint256)))
      .size > 1
  ) {
    await deps.sleep(45_000);
    tlsSeries.push(await collect());
  }
  warnings.push(...(tlsSeries.at(-1) ?? first).warnings);
  const certificates = tlsSeries.flatMap((series) => series.certificates);
  const fingerprints = [...new Set(tlsSeries.flatMap((series) => series.fingerprints))];
  const available = certificates.length > 0 ? "verified" : "unverified";
  const tlsStatus = tlsSeries.some((series) => series.discrepancies.length > 0)
    ? "mismatch"
    : available;
  return { certificates, tlsSeries, tlsStatus, fingerprints };
}
async function checkServer(deps: DomainDeps, { warnings, discrepancies }: Findings) {
  let server: null | string = null;
  try {
    const response = await retry(
      deps,
      async () =>
        await deps.fetch(`${origin}/`, {
          method: "HEAD",
          headers: { "Cache-Control": "no-cache" },
          redirect: "manual",
          signal: timeout(15_000),
        }),
    );
    server = response.headers.get("server");
    if (server?.toLowerCase() === "cloudflare" || response.headers.has("cf-ray")) {
      discrepancies.push(`HTTP ${origin}/ — response passed through the Cloudflare proxy`);
    } else if ([408, 429].includes(response.status) || response.status >= 500) {
      warnings.push(`HTTP ${origin}/ — verification failed: HTTP ${response.status}`);
    } else if (server !== "GitHub.com" || response.status !== 200) {
      discrepancies.push(
        `HTTP ${origin}/ — HTTP ${response.status}, server header ${server ?? "missing"}, expected GitHub.com`,
      );
    }
  } catch (error) {
    warnings.push(`HTTP ${origin}/ — verification failed: ${networkReason(error)}`);
  }

  return server;
}
async function inspectDomain(deps: DomainDeps) {
  const warnings: string[] = [];
  const discrepancies: string[] = [];
  const findings = { warnings, discrepancies };
  const dns = await checkResolvers(deps, findings);
  const authority = await checkAuthority(deps, findings);
  const tls = await checkCertificates(deps, findings);
  const server = await checkServer(deps, findings);
  return {
    ...dns,
    authoritative: authority,
    ...tls,
    server,
    discrepancies: [...new Set(discrepancies)],
    warnings: [...new Set(warnings)],
  };
}
/** DNS, nameserver, DNSSEC, TTL and TLS checks of hse.nalinor.dev. Never throws. An answer
that contradicts the expected state is a discrepancy; a resolver, address or page that could
not be reached is only a warning, since the file checks fail anyway when the site is down. */
export async function checkDomain(overrides: Partial<DomainDeps> = {}): Promise<DomainReport> {
  return await inspectDomain({ ...defaults, ...overrides });
}
