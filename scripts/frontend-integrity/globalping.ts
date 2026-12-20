import { Buffer } from "node:buffer";

import { githubPagesIps, hostRecords, normalizeFingerprint, type DnsRecord } from "./dns-checks.ts";
import { boundedRead } from "./site-fetch.ts";

const api = "https://api.globalping.io/v1/measurements";
const target = "hse.nalinor.dev";
const locations = [{ magic: "RU+eyeball-network", limit: 3 }];
const recordTypes: Record<string, number> = { A: 1, CNAME: 5 };

export type GlobalpingDeps = {
  fetch: (input: string, init?: RequestInit) => Promise<Response>;
  sleep: (ms: number, signal?: AbortSignal) => Promise<unknown>;
  signal?: AbortSignal;
  timeoutMs: number;
};
export type ProbeReport = {
  measurement: "dns" | "http";
  utc: string;
  reasons: string[];
  retry?: "unverified" | "confirmed" | "recovered";
  country: string | null;
  city: string | null;
  asn: number | null;
  network: string | null;
  status: string;
  resolver?: string | null;
  address?: string | null;
};
type Probe = { country?: string; city?: string; asn?: number; network?: string };
type Result = Record<string, unknown> & { status?: string };
type Measurement = { status?: string; results?: { probe?: Probe; result?: Result }[] };

const text = (value: unknown) => (typeof value === "string" ? value : null);

function evaluateDnsProbe(result: Result) {
  const answers = Array.isArray(result["answers"]) ? (result["answers"] as Record<string, unknown>[]) : [];
  const records: DnsRecord[] = answers.map((answer) => ({
    name: text(answer["name"]) ?? "",
    type: recordTypes[text(answer["type"]) ?? ""] ?? 0,
    ttl: Number(answer["ttl"]),
    data: text(answer["value"]) ?? "",
  }));
  return hostRecords(`resolver ${text(result["resolver"]) ?? "?"}`, records).discrepancies;
}

export type HttpExpectation = {
  /** Fingerprints the verifier itself saw on the GitHub Pages addresses. */
  fingerprints: readonly string[];
  version: Buffer;
  previousVersionDigest?: string | undefined;
  /** When the active deployment was created and when the probes ran, in ms. */
  deployedAt: number;
  now: number;
};

/** A deploy reaches the Pages CDN caches within minutes; an older version.json is only a warning then. */
const propagationMs = 15 * 60_000;

/** Discrepancies are answers no honest path produces. A body that differs from the verified
 * version.json goes to `retry` first, since a CDN node can lag behind the deploy. */
function evaluateHttpProbe(result: Result, expected: HttpExpectation) {
  const discrepancies: string[] = [];
  const warnings: string[] = [];
  const retry: string[] = [];
  const headers = (result["headers"] ?? {}) as Record<string, unknown>;
  const server = Object.entries(headers).find(([name]) => name.toLowerCase() === "server")?.[1];
  const tls = result["tls"] as
    | { fingerprint256?: unknown; authorized?: unknown; issuer?: { O?: unknown }; subject?: { alt?: unknown } }
    | null
    | undefined;
  const address = text(result["resolvedAddress"]);
  if (result["statusCode"] === 408 || result["statusCode"] === 504) {
    warnings.push(`HTTP ${result["statusCode"]} — request timed out`);
    return { discrepancies, warnings, retry };
  }
  if (result["statusCode"] !== 200) discrepancies.push(`HTTP ${String(result["statusCode"])}, expected 200`);
  if (address === null || !githubPagesIps.includes(address)) {
    discrepancies.push(`address ${address ?? "unknown"} is outside the address range for GitHub Pages`);
  }
  if (tls?.authorized === false) discrepancies.push("certificate chain validation failed");
  const seen = text(tls?.fingerprint256);
  const fingerprint = seen === null ? null : normalizeFingerprint(seen);
  if (fingerprint === null) {
    discrepancies.push("missing certificate");
  } else if (!expected.fingerprints.includes(fingerprint)) {
    const issuer = text(tls?.issuer?.O);
    const alt = text(tls?.subject?.alt);
    if (tls?.authorized === true && issuer === "Let's Encrypt" && alt === `DNS:${target}`) {
      warnings.push(`certificate ${fingerprint} — different valid Let's Encrypt certificate (possibly rotating)`);
    } else {
      discrepancies.push(
        `certificate ${fingerprint} (${issuer ?? "issuer missing"}, ${alt ?? "SAN missing"}), expected ${expected.fingerprints.join(" or ")}`,
      );
    }
  }
  if (server !== "GitHub.com") discrepancies.push(`server header ${String(server ?? "missing")}, expected GitHub.com`);
  const body = text(result["rawBody"]);
  if (result["truncated"] !== false || body === null || !Buffer.from(body, "utf8").equals(expected.version)) {
    if (body !== null && result["truncated"] === false &&
      expected.now >= expected.deployedAt && expected.now - expected.deployedAt < propagationMs &&
      Bun.SHA256.hash(body, "hex") === expected.previousVersionDigest) {
      warnings.push("/version.json still matches the previous deployment (stale CDN cache)");
    } else {
      retry.push("/version.json bytes do not match SHA256SUMS");
    }
  }
  return { discrepancies, warnings, retry };
}

async function json<T>(response: Response) {
  return JSON.parse((await boundedRead(response, 4 * 1024 ** 2, true)).bytes.toString("utf8")) as T;
}

function requestSignal(signal?: AbortSignal) {
  const timeout = AbortSignal.timeout(15_000);
  return signal ? AbortSignal.any([signal, timeout]) : timeout;
}

async function measure(deps: GlobalpingDeps, body: object, deadline: number): Promise<Measurement> {
  const created = await deps.fetch(api, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
    signal: requestSignal(deps.signal),
  });
  if (created.status !== 202) {
    await created.body?.cancel().catch(() => undefined);
    throw new Error(`HTTP ${created.status}${created.status === 429 ? ", rate limit exceeded" : ""}`);
  }
  const { id } = await json<{ id?: unknown }>(created);
  if (typeof id !== "string" || !/^[\w-]{1,64}$/u.test(id)) throw new Error("invalid measurement ID");
  for (;;) {
    const response = await deps.fetch(`${api}/${id}`, { signal: requestSignal(deps.signal) });
    if (response.status !== 200) {
      await response.body?.cancel().catch(() => undefined);
      throw new Error(`HTTP ${response.status}`);
    }
    const measurement = await json<Measurement>(response);
    if (measurement.status !== "in-progress") return measurement;
    if (Date.now() >= deadline) throw new Error("measurement timed out");
    await deps.sleep(1_000, deps.signal);
  }
}

const retryPauseMs = 90_000;

const defaults: GlobalpingDeps = {
  fetch,
  timeoutMs: 60_000,
  sleep: (ms, signal) => new Promise<void>((resolve, reject) => {
    signal?.throwIfAborted();
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", cancel);
      resolve();
    }, ms);
    function cancel() {
      clearTimeout(timer);
      reject(signal?.reason);
    }
    signal?.addEventListener("abort", cancel, { once: true });
  }),
};

/** Asks residential probes in Russia for the DNS answer and /version.json. Problems of the
 * API itself are warnings; an answer that differs from the verified site is a discrepancy, and a
 * different body counts only if a second measurement after a pause still sees it. */
export async function globalpingChecks(
  expected: HttpExpectation,
  overrides: Partial<GlobalpingDeps> = {},
) {
  const deps = { ...defaults, ...overrides };
  const deadline = Date.now() + deps.timeoutMs;
  const probes: ProbeReport[] = [];
  const discrepancies: string[] = [];
  const warnings: string[] = [];
  const requests = [
    { type: "dns", target, locations, measurementOptions: { query: { type: "A" } } },
    {
      type: "http",
      target,
      locations,
      measurementOptions: {
        protocol: "HTTPS",
        request: { method: "GET", path: "/version.json", headers: { "Cache-Control": "no-cache" } },
      },
    },
  ] as const;
  const pending: ProbeReport[] = [];
  const place = (probe: ProbeReport) =>
    `Globalping ${probe.measurement} ${probe.city ?? "?"}, AS${probe.asn ?? "?"} (${probe.network ?? "?"}) — `;
  const failed = (kind: string, error: unknown) => {
    const reason = error instanceof Error ? error.message : "";
    warnings.push(`Globalping ${kind} — ${/^(?:HTTP \d|invalid measurement ID$|measurement timed out$)/u.test(reason) ? reason : "API unavailable"}`);
  };
  const evaluate = (kind: "dns" | "http", measurement: Measurement, now: number, repeat = false) => {
    const results = measurement.results ?? [];
    if (!results.length) warnings.push(`Globalping ${kind} — no probes available`);
    for (const { probe = {}, result = {} } of results) {
      const row: ProbeReport = {
        measurement: kind,
        utc: new Date(now).toISOString(),
        reasons: [],
        country: probe.country ?? null,
        city: probe.city ?? null,
        asn: probe.asn ?? null,
        network: probe.network ?? null,
        status: result.status ?? "unknown",
        ...(kind === "dns" ? { resolver: text(result["resolver"]) } : { address: text(result["resolvedAddress"]) }),
      };
      probes.push(row);
      const warn = (message: string) => {
        row.reasons.push(message);
        warnings.push(place(row) + message);
      };
      const mismatch = (message: string) => {
        row.reasons.push(message);
        discrepancies.push(place(row) + message);
      };
      if (result.status !== "finished") {
        const code = text(result["rawOutput"])?.match(/\b(?:ETIMEDOUT|ECONN[A-Z]+|ENET[A-Z]+|EHOST[A-Z]+|timeout|timed out)\b/iu)?.[0];
        warn(`probe did not complete the test (${code ?? row.status})`);
      } else if (kind === "dns" && result["statusCodeName"] !== "NOERROR") {
        warn(`resolver returned ${text(result["statusCodeName"]) ?? "?"}`);
      } else if (kind === "dns") {
        evaluateDnsProbe(result).forEach(mismatch);
      } else {
        const found = evaluateHttpProbe(result, { ...expected, now });
        found.discrepancies.forEach(mismatch);
        found.warnings.forEach(warn);
        if (!repeat && found.retry.length) {
          row.retry = "unverified";
          row.reasons.push(...found.retry);
          pending.push(row);
        } else if (repeat) {
          const same = pending.filter((first) => row.asn !== null && first.asn === row.asn && first.country === row.country);
          if (same.length && found.retry.length) {
            for (const first of same) first.retry = "confirmed";
            found.retry.forEach((reason) => mismatch(reason + " on a second measurement as well"));
          } else if (found.retry.length) {
            found.retry.forEach(warn);
            row.retry = "unverified";
          } else if (result["statusCode"] === 200 && !found.discrepancies.length) {
            for (const first of same) if (first.retry === "unverified") first.retry = "recovered";
          }
        }
      }
    }
  };

  await Promise.all(requests.map(async (body) => {
    try {
      evaluate(body.type, await measure(deps, body, deadline), expected.now);
    } catch (error) {
      failed(body.type, error);
    }
  }));
  if (pending.length && !deps.signal?.aborted) {
    try {
      await deps.sleep(retryPauseMs, deps.signal);
      deps.signal?.throwIfAborted();
      const asns = [...new Set(pending.flatMap(({ asn }) => asn === null ? [] : [asn]))];
      const retry = { ...requests[1], locations: asns.length
        ? asns.map((asn) => ({ magic: `RU+AS${asn}+eyeball-network`, limit: 1 })) : locations };
      const again = await measure(deps, retry, Date.now() + deps.timeoutMs);
      evaluate("http", again, Date.now(), true);
    } catch (error) {
      failed("http", error);
    }
    for (const row of pending) {
      if (row.retry === "unverified") warnings.push(place(row) + row.reasons.join(", ") + " — could not confirm with a second measurement on the same network");
    }
  }
  return { probes, discrepancies, warnings };
}
