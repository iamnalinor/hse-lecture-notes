import { Buffer } from "node:buffer";

import { githubPagesIps, hostRecords, normalizeFingerprint, type DnsRecord } from "./dns-checks.ts";
import { boundedRead } from "./site-fetch.ts";

const api = "https://api.globalping.io/v1/measurements";
const target = "hse.nalinor.dev";
const locations = [{ magic: "RU+eyeball-network", limit: 3 }];
const recordTypes: Record<string, number> = { A: 1, CNAME: 5 };

export type GlobalpingDeps = {
  fetch: (input: string, init?: RequestInit) => Promise<Response>;
  sleep: (ms: number) => Promise<unknown>;
  timeoutMs: number;
};
export type ProbeReport = {
  measurement: "dns" | "http";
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

export function evaluateDnsProbe(result: Result) {
  const answers = Array.isArray(result["answers"]) ? (result["answers"] as Record<string, unknown>[]) : [];
  const records: DnsRecord[] = answers.map((answer) => ({
    name: text(answer["name"]) ?? "",
    type: recordTypes[text(answer["type"]) ?? ""] ?? 0,
    ttl: Number(answer["ttl"]),
    data: text(answer["value"]) ?? "",
  }));
  return hostRecords(`резолвер ${text(result["resolver"]) ?? "?"}`, records).discrepancies;
}

export type HttpExpectation = {
  /** Fingerprints the verifier itself saw on the GitHub Pages addresses. */
  fingerprints: readonly string[];
  version: Buffer;
  /** When the active deployment was created and when the probes ran, in ms. */
  deployedAt: number;
  now: number;
};

/** A deploy reaches the Pages CDN caches within minutes; an older version.json is only a warning then. */
const propagationMs = 15 * 60_000;

function olderVersion(body: string, deployedAt: number) {
  try {
    const parsed = JSON.parse(body) as { id?: unknown; builtAt?: unknown };
    const builtAt = typeof parsed.builtAt === "string" ? Date.parse(parsed.builtAt) : Number.NaN;
    return typeof parsed.id === "string" && builtAt < deployedAt;
  } catch {
    return false;
  }
}

/** Discrepancies are answers no honest path produces. A body that differs from the verified
 * version.json goes to `retry` first, since a CDN node can lag behind the deploy. */
export function evaluateHttpProbe(result: Result, expected: HttpExpectation) {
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
  if (result["statusCode"] !== 200) discrepancies.push(`HTTP ${String(result["statusCode"])}, ожидался 200`);
  if (address === null || !githubPagesIps.includes(address)) {
    discrepancies.push(`адрес ${address ?? "неизвестен"} не входит в адреса GitHub Pages`);
  }
  const seen = text(tls?.fingerprint256);
  const fingerprint = seen === null ? null : normalizeFingerprint(seen);
  if (fingerprint === null) {
    discrepancies.push("сертификат отсутствует");
  } else if (!expected.fingerprints.includes(fingerprint)) {
    const issuer = text(tls?.issuer?.O);
    const alt = text(tls?.subject?.alt);
    if (tls?.authorized === true && issuer === "Let's Encrypt" && alt === `DNS:${target}`) {
      warnings.push(`сертификат ${fingerprint} — другой действующий Let's Encrypt (вероятно, обновление)`);
    } else {
      discrepancies.push(
        `сертификат ${fingerprint} (${issuer ?? "издатель не указан"}, ${alt ?? "SAN отсутствует"}), ожидался ${expected.fingerprints.join(" или ")}`,
      );
    }
  }
  if (server !== "GitHub.com") discrepancies.push(`заголовок server ${String(server ?? "отсутствует")}, ожидался GitHub.com`);
  const body = text(result["rawBody"]);
  if (result["truncated"] !== false || body === null || !Buffer.from(body, "utf8").equals(expected.version)) {
    if (body !== null && expected.now - expected.deployedAt < propagationMs && olderVersion(body, expected.deployedAt)) {
      warnings.push("тело /version.json от предыдущего деплоя — кэш CDN ещё не обновился");
    } else {
      retry.push("тело /version.json не совпадает с байтами из SHA256SUMS");
    }
  }
  return { discrepancies, warnings, retry };
}

async function json<T>(response: Response) {
  return JSON.parse((await boundedRead(response, 4 * 1024 ** 2, true)).bytes.toString("utf8")) as T;
}

async function measure(deps: GlobalpingDeps, body: object, deadline: number): Promise<Measurement> {
  const created = await deps.fetch(api, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(15_000),
  });
  if (created.status !== 202) {
    await created.body?.cancel().catch(() => undefined);
    throw new Error(`HTTP ${created.status}${created.status === 429 ? ", исчерпан лимит запросов" : ""}`);
  }
  const { id } = await json<{ id?: unknown }>(created);
  if (typeof id !== "string" || !/^[\w-]{1,64}$/u.test(id)) throw new Error("некорректный ID измерения");
  for (;;) {
    const response = await deps.fetch(`${api}/${id}`, { signal: AbortSignal.timeout(15_000) });
    if (response.status !== 200) {
      await response.body?.cancel().catch(() => undefined);
      throw new Error(`HTTP ${response.status}`);
    }
    const measurement = await json<Measurement>(response);
    if (measurement.status !== "in-progress") return measurement;
    if (Date.now() >= deadline) throw new Error("измерение не завершилось вовремя");
    await deps.sleep(1_000);
  }
}

const retryPauseMs = 90_000;

const defaults: GlobalpingDeps = { fetch, sleep: Bun.sleep, timeoutMs: 60_000 };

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
  const record = (kind: "dns" | "http", probe: Probe, result: Result) => {
    probes.push({
      measurement: kind,
      country: probe.country ?? null,
      city: probe.city ?? null,
      asn: probe.asn ?? null,
      network: probe.network ?? null,
      status: result.status ?? "unknown",
      ...(kind === "dns" ? { resolver: text(result["resolver"]) } : { address: text(result["resolvedAddress"]) }),
    });
    return `Globalping ${kind} ${probe.city ?? "?"}, AS${probe.asn ?? "?"} (${probe.network ?? "?"}) — `;
  };
  const failed = (kind: string, error: unknown) => {
    const reason = error instanceof Error ? error.message : "";
    warnings.push(`Globalping ${kind} — ${/^(?:HTTP \d|некоррект|измерение)/u.test(reason) ? reason : "API недоступен"}`);
  };
  /** Evaluates the finished probes; returns whether a body mismatch needs a second measurement. */
  const evaluate = (kind: "dns" | "http", measurement: Measurement, now: number, final: boolean) => {
    const results = measurement.results ?? [];
    if (results.length === 0) warnings.push(`Globalping ${kind} — нет доступных проб`);
    let retry = false;
    for (const { probe = {}, result = {} } of results) {
      const prefix = record(kind, probe, result);
      if (result.status !== "finished") {
        warnings.push(`${prefix}проба не завершила тест (${result.status ?? "?"})`);
      } else if (kind === "dns" && result["statusCodeName"] !== "NOERROR") {
        warnings.push(`${prefix}резолвер ответил ${text(result["statusCodeName"]) ?? "?"}`);
      } else if (kind === "dns") {
        discrepancies.push(...evaluateDnsProbe(result).map((message) => prefix + message));
      } else {
        const found = evaluateHttpProbe(result, { ...expected, now });
        discrepancies.push(...found.discrepancies.map((message) => prefix + message));
        warnings.push(...found.warnings.map((message) => prefix + message));
        if (final) discrepancies.push(...found.retry.map((message) => `${prefix}${message} и при повторном замере`));
        else if (found.retry.length > 0) retry = true;
      }
    }
    return retry;
  };

  const [dns, http] = await Promise.allSettled(requests.map((body) => measure(deps, body, deadline)));
  if (dns!.status === "rejected") failed("dns", dns!.reason);
  else evaluate("dns", dns!.value, expected.now, true);
  if (http!.status === "rejected") {
    failed("http", http!.reason);
  } else if (evaluate("http", http!.value, expected.now, false)) {
    await deps.sleep(retryPauseMs);
    try {
      const again = await measure(deps, requests[1], Date.now() + deps.timeoutMs);
      evaluate("http", again, expected.now + retryPauseMs, true);
    } catch (error) {
      failed("http", error);
      warnings.push("Globalping http — тело /version.json отличалось, а повторный замер не удался");
    }
  }
  return { probes, discrepancies, warnings };
}
