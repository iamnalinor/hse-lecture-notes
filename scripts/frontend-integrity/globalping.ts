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

export function evaluateHttpProbe(result: Result, fingerprint: string, version: Buffer) {
  const discrepancies: string[] = [];
  const headers = (result["headers"] ?? {}) as Record<string, unknown>;
  const server = Object.entries(headers).find(([name]) => name.toLowerCase() === "server")?.[1];
  const tls = result["tls"] as { fingerprint256?: unknown } | null | undefined;
  const address = text(result["resolvedAddress"]);
  if (result["statusCode"] !== 200) discrepancies.push(`HTTP ${String(result["statusCode"])}, ожидался 200`);
  if (address === null || !githubPagesIps.includes(address)) {
    discrepancies.push(`адрес ${address ?? "неизвестен"} не входит в адреса GitHub Pages`);
  }
  const seen = text(tls?.fingerprint256);
  if (seen === null || normalizeFingerprint(seen) !== fingerprint) {
    discrepancies.push(`сертификат ${seen ? normalizeFingerprint(seen) : "отсутствует"}, ожидался ${fingerprint}`);
  }
  if (server !== "GitHub.com") discrepancies.push(`заголовок server ${String(server ?? "отсутствует")}, ожидался GitHub.com`);
  const body = text(result["rawBody"]);
  if (result["truncated"] !== false || body === null || !Buffer.from(body, "utf8").equals(version)) {
    discrepancies.push("тело /version.json не совпадает с байтами из SHA256SUMS");
  }
  return discrepancies;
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

const defaults: GlobalpingDeps = { fetch, sleep: Bun.sleep, timeoutMs: 60_000 };

/** Asks residential probes in Russia for the DNS answer and /version.json. Problems of the
 * API itself are warnings; an answer that differs from the verified site is a discrepancy. */
export async function globalpingChecks(
  expected: { fingerprint: string; version: Buffer },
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
  const outcomes = await Promise.allSettled(requests.map((body) => measure(deps, body, deadline)));
  outcomes.forEach((outcome, index) => {
    const kind = requests[index]!.type;
    if (outcome.status === "rejected") {
      const reason = outcome.reason instanceof Error ? outcome.reason.message : "";
      warnings.push(
        `Globalping ${kind} — ${/^(?:HTTP \d|некоррект|измерение)/u.test(reason) ? reason : "API недоступен"}`,
      );
      return;
    }
    const results = outcome.value.results ?? [];
    if (results.length === 0) warnings.push(`Globalping ${kind} — нет доступных проб`);
    for (const { probe = {}, result = {} } of results) {
      const where = `${probe.city ?? "?"}, AS${probe.asn ?? "?"} (${probe.network ?? "?"})`;
      probes.push({
        measurement: kind,
        country: probe.country ?? null,
        city: probe.city ?? null,
        asn: probe.asn ?? null,
        network: probe.network ?? null,
        status: result.status ?? "unknown",
        ...(kind === "dns"
          ? { resolver: text(result["resolver"]) }
          : { address: text(result["resolvedAddress"]) }),
      });
      if (result.status !== "finished") {
        warnings.push(`Globalping ${kind} ${where} — проба не завершила тест (${result.status ?? "?"})`);
        continue;
      }
      if (kind === "dns" && result["statusCodeName"] !== "NOERROR") {
        warnings.push(`Globalping dns ${where} — резолвер ответил ${text(result["statusCodeName"]) ?? "?"}`);
        continue;
      }
      const found =
        kind === "dns"
          ? evaluateDnsProbe(result)
          : evaluateHttpProbe(result, expected.fingerprint, expected.version);
      discrepancies.push(...found.map((message) => `Globalping ${kind} ${where} — ${message}`));
    }
  });
  return { probes, discrepancies, warnings };
}
