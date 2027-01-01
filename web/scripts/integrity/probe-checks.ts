import { Buffer } from "node:buffer";

import type { DnsRecord } from "./dns-transport.ts";

import { githubPagesIps, hostRecords, normalizeFingerprint } from "./dns-records.ts";

const target = "hse.nalinor.dev";
const recordTypes: Record<string, number> = { A: 1, CNAME: 5 };

export type Result = Record<string, unknown> & { status?: string };
export const text = (value: unknown): null | string => (typeof value === "string" ? value : null);

export function evaluateDnsProbe(result: Result, warn: (message: string) => void): string[] {
  const answers = Array.isArray(result["answers"])
    ? (result["answers"] as Record<string, unknown>[])
    : [];
  const records: DnsRecord[] = answers.map((answer) => ({
    name: text(answer["name"]) ?? "",
    type: recordTypes[text(answer["type"]) ?? ""] ?? 0,
    ttl: Number(answer["ttl"]),
    data: text(answer["value"]) ?? "",
  }));
  return hostRecords(`resolver ${text(result["resolver"]) ?? "?"}`, records, warn).discrepancies;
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
version.json goes to `retry` first, since a CDN node can lag behind the deploy. */
export function evaluateHttpProbe(
  result: Result,
  expected: HttpExpectation,
): { discrepancies: string[]; warnings: string[]; retry: string[] } {
  const discrepancies: string[] = [];
  const warnings: string[] = [];
  const retry: string[] = [];
  const isTimedOut = result["statusCode"] === 408 || result["statusCode"] === 504;
  checkAddress(result, discrepancies, isTimedOut);
  checkTls(result, expected, { warnings, discrepancies, hasTimedOut: isTimedOut });
  if (isTimedOut) {
    warnings.push(`HTTP ${String(result["statusCode"])} — request timed out`);
    return { discrepancies, warnings, retry };
  }
  // Pages may fail briefly. The address and certificate checked above still count as evidence.
  if (isTransientStatus(result["statusCode"])) {
    warnings.push(`HTTP ${String(result["statusCode"])} — temporary server error`);
    return { discrepancies, warnings, retry };
  }
  checkServer(result, discrepancies);
  checkBody(result, expected, { warnings, retry });
  return { discrepancies, warnings, retry };
}

const isTransientStatus = (status: unknown): status is number =>
  typeof status === "number" && (status === 429 || status >= 500);

function checkServer(result: Result, discrepancies: string[]) {
  const headers = (result["headers"] ?? {}) as Record<string, unknown>;
  const server = Object.entries(headers).find(([name]) => name.toLowerCase() === "server")?.[1];
  if (server !== "GitHub.com") {
    discrepancies.push(`server header ${text(server) ?? "missing"}, expected GitHub.com`);
  }
}
function checkAddress(result: Result, discrepancies: string[], hasTimedOut: boolean) {
  const address = text(result["resolvedAddress"]);
  if (!hasTimedOut && result["statusCode"] !== 200 && !isTransientStatus(result["statusCode"])) {
    discrepancies.push(`HTTP ${String(result["statusCode"])}, expected 200`);
  }
  if (address === null ? !hasTimedOut : !githubPagesIps.includes(address)) {
    discrepancies.push(
      `address ${address ?? "unknown"} is outside the address range for GitHub Pages`,
    );
  }
}
const issuerLabel = (value: null | string) => value ?? "issuer missing";
const altLabel = (value: null | string) => value ?? "SAN missing";
function readTls(result: Result) {
  const tls = result["tls"] as
    | null
    | undefined
    | {
        fingerprint256?: unknown;
        authorized?: unknown;
        issuer?: { O?: unknown };
        subject?: { alt?: unknown };
      };
  return {
    authorized: tls?.authorized,
    issuer: text(tls?.issuer?.O),
    alt: text(tls?.subject?.alt),
    fingerprint: text(tls?.fingerprint256),
  };
}
function checkTls(
  result: Result,
  expected: HttpExpectation,
  {
    warnings,
    discrepancies,
    hasTimedOut,
  }: { warnings: string[]; discrepancies: string[]; hasTimedOut: boolean },
) {
  const tls = readTls(result);
  if (tls.authorized === false) {
    discrepancies.push("certificate chain validation failed");
  }
  const seen = tls.fingerprint;
  const fingerprint = seen === null ? null : normalizeFingerprint(seen);
  if (fingerprint === null) {
    if (!hasTimedOut) {
      discrepancies.push("missing certificate");
    }
  } else if (!expected.fingerprints.includes(fingerprint)) {
    const { issuer, alt } = tls;
    if (issuer === "Let's Encrypt" && tls.authorized === true && alt === `DNS:${target}`) {
      warnings.push(
        `certificate ${fingerprint} — different valid Let's Encrypt certificate (possibly rotating)`,
      );
    } else {
      discrepancies.push(
        `certificate ${fingerprint} (${issuerLabel(issuer)}, ${altLabel(alt)}), expected ${expected.fingerprints.join(" or ")}`,
      );
    }
  }
}
function checkBody(
  result: Result,
  expected: HttpExpectation,
  { warnings, retry }: { warnings: string[]; retry: string[] },
) {
  const body = text(result["rawBody"]);
  if (
    body === null ||
    result["truncated"] !== false ||
    !Buffer.from(body, "utf8").equals(expected.version)
  ) {
    if (
      body !== null &&
      result["truncated"] === false &&
      expected.now >= expected.deployedAt &&
      expected.now - expected.deployedAt < propagationMs &&
      Bun.SHA256.hash(body, "hex") === expected.previousVersionDigest
    ) {
      warnings.push("/version.json still matches the previous deployment (stale CDN cache)");
    } else {
      retry.push("/version.json bytes do not match SHA256SUMS");
    }
  }
}
