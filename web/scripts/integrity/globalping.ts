import type { HttpExpectation } from "./probe-checks.ts";

import {
  createEvaluator,
  type Measurement,
  type ProbeReport,
  type ProbeSummary,
  reportPending,
} from "./probe-results.ts";
import { boundedRead, cancelBody } from "./site-fetch.ts";

const api = "https://api.globalping.io/v1/measurements";
const target = "hse.nalinor.dev";
const locations = [{ magic: "RU+eyeball-network", limit: 3 }];
export type GlobalpingDeps = {
  fetch: (input: string, init?: RequestInit) => Promise<Response>;
  sleep: (ms: number, signal?: AbortSignal) => Promise<unknown>;
  signal?: AbortSignal;
  timeoutMs: number;
};
async function json<T>(response: Response) {
  const data = await boundedRead(response, 4 * 1024 ** 2, true);
  return JSON.parse(data.bytes.toString("utf8")) as T;
}

function requestSignal(signal?: AbortSignal) {
  const timeout = AbortSignal.timeout(15_000);
  return signal === undefined ? timeout : AbortSignal.any([signal, timeout]);
}

async function measure(deps: GlobalpingDeps, body: object, deadline: number): Promise<Measurement> {
  const created = await deps.fetch(api, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
    signal: requestSignal(deps.signal),
  });
  if (created.status !== 202) {
    await cancelBody(created.body);
    throw new Error(
      `HTTP ${created.status}${created.status === 429 ? ", rate limit exceeded" : ""}`,
    );
  }
  const { id } = await json<{ id?: unknown }>(created);
  if (typeof id !== "string" || !/^[\w-]{1,64}$/u.test(id)) {
    throw new Error("invalid measurement ID");
  }
  return await poll(deps, id, deadline);
}
async function poll(deps: GlobalpingDeps, id: string, deadline: number) {
  for (;;) {
    const response = await deps.fetch(`${api}/${id}`, { signal: requestSignal(deps.signal) });
    if (response.status !== 200) {
      await cancelBody(response.body);
      throw new Error(`HTTP ${response.status}`);
    }
    const measurement = await json<Measurement>(response);
    if (measurement.status !== "in-progress") {
      return measurement;
    }
    if (Date.now() >= deadline) {
      throw new Error("measurement timed out");
    }
    await deps.sleep(1000, deps.signal);
  }
}

const retryPauseMs = 90_000;

const defaults: GlobalpingDeps = {
  fetch,
  timeoutMs: 60_000,
  sleep: async (ms, signal) => {
    await new Promise<void>((resolve, reject) => {
      signal?.throwIfAborted();
      const timer = setTimeout(() => {
        signal?.removeEventListener("abort", cancel);
        resolve();
      }, ms);
      function cancel() {
        clearTimeout(timer);
        reject(new DOMException("Measurement cancelled", "AbortError"));
      }
      signal?.addEventListener("abort", cancel, { once: true });
    });
  },
};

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
async function repeatMeasurement(deps: GlobalpingDeps, pending: ProbeReport[]) {
  await deps.sleep(retryPauseMs, deps.signal);
  deps.signal?.throwIfAborted();
  const asns = [...new Set(pending.map(({ asn }) => asn).filter((asn) => asn !== null))];
  const retry = {
    ...requests[1],
    locations:
      asns.length > 0
        ? asns.map((asn) => ({ magic: `RU+AS${asn}+eyeball-network`, limit: 1 }))
        : locations,
  };
  return await measure(deps, retry, Date.now() + deps.timeoutMs);
}
/** Asks residential probes in Russia for the DNS answer and /version.json. Problems of the
API itself are warnings; an answer that differs from the verified site is a discrepancy, and a
different body counts only if a second measurement after a pause still sees it. */
export async function globalpingChecks(
  expected: HttpExpectation,
  overrides: Partial<GlobalpingDeps> = {},
): Promise<ProbeSummary> {
  const deps = { ...defaults, ...overrides };
  const deadline = Date.now() + deps.timeoutMs;
  const summary: ProbeSummary = { probes: [], discrepancies: [], warnings: [] };
  const pending: ProbeReport[] = [];
  const failed = (kind: string, error: unknown) => {
    const reason = error instanceof Error ? error.message : "";
    summary.warnings.push(
      `Globalping ${kind} — ${/^(?:HTTP \d|invalid measurement ID$|measurement timed out$)/u.test(reason) ? reason : "API unavailable"}`,
    );
  };
  const evaluate = createEvaluator({ ...summary, pending }, expected);
  await Promise.all(
    requests.map(async (body) => {
      try {
        evaluate(body.type, await measure(deps, body, deadline), { now: expected.now });
      } catch (error) {
        failed(body.type, error);
      }
    }),
  );
  if (pending.length > 0 && deps.signal?.aborted !== true) {
    try {
      const again = await repeatMeasurement(deps, pending);
      evaluate("http", again, { now: Date.now(), isRepeat: true });
    } catch (error) {
      failed("http", error);
    }
    reportPending(pending, summary.warnings);
  }
  return summary;
}
