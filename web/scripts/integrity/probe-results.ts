import {
  evaluateDnsProbe,
  evaluateHttpProbe,
  type HttpExpectation,
  type Result,
  text,
} from "./probe-checks.ts";

export type ProbeReport = {
  measurement: "dns" | "http";
  utc: string;
  reasons: string[];
  retry?: "confirmed" | "recovered" | "unverified";
  country: null | string;
  city: null | string;
  asn: null | number;
  network: null | string;
  status: string;
  resolver?: null | string;
  address?: null | string;
};
type Probe = { country?: string; city?: string; asn?: number; network?: string };
export type Measurement = { status?: string; results?: { probe?: Probe; result?: Result }[] };

const place = (probe: ProbeReport) =>
  `Globalping ${probe.measurement} ${probe.city ?? "?"}, AS${probe.asn ?? "?"} (${probe.network ?? "?"}) — `;
export function reportPending(pending: ProbeReport[], warnings: string[]): void {
  for (const row of pending) {
    if (row.retry === "unverified") {
      warnings.push(
        `${
          place(row) + row.reasons.join(", ")
        } — could not confirm with a second measurement on the same network`,
      );
    }
  }
}
export type ProbeSummary = { probes: ProbeReport[]; discrepancies: string[]; warnings: string[] };
function probeRow(
  { probe, result }: { probe: Probe; result: Result },
  kind: ProbeReport["measurement"],
  now: number,
) {
  const row: ProbeReport = {
    measurement: kind,
    utc: new Date(now).toISOString(),
    reasons: [],
    country: probe.country ?? null,
    city: probe.city ?? null,
    asn: probe.asn ?? null,
    network: probe.network ?? null,
    status: result.status ?? "unknown",
    ...(kind === "dns"
      ? { resolver: text(result["resolver"]) }
      : { address: text(result["resolvedAddress"]) }),
  };
  return row;
}
function compareRetry(
  { pending, row, result }: { pending: ProbeReport[]; row: ProbeReport; result: Result },
  found: ReturnType<typeof evaluateHttpProbe>,
  { warn, mismatch }: { warn: (message: string) => void; mismatch: (message: string) => void },
) {
  const same = pending.filter(
    (first) => row.asn !== null && first.asn === row.asn && first.country === row.country,
  );
  if (found.retry.length === 0) {
    markRecovered(same, result, found.discrepancies);
    return null;
  }
  if (same.length > 0) {
    for (const first of same) {
      first.retry = "confirmed";
    }
    for (const reason of found.retry) {
      mismatch(`${reason} on a second measurement as well`);
    }
  } else {
    for (const reason of found.retry) {
      warn(reason);
    }
    return "unverified" as const;
  }
  return null;
}
function markRecovered(same: ProbeReport[], result: Result, discrepancies: string[]) {
  if (result["statusCode"] !== 200 || discrepancies.length > 0) {
    return;
  }
  for (const first of same) {
    if (first.retry === "unverified") {
      first.retry = "recovered";
    }
  }
}
function httpInspector(pending: ProbeReport[], expected: HttpExpectation) {
  return function inspectHttp(
    { row, result }: { row: ProbeReport; result: Result },
    { warn, mismatch }: { warn: (message: string) => void; mismatch: (message: string) => void },
    { isRepeat, now }: { isRepeat: boolean; now: number },
  ) {
    const found = evaluateHttpProbe(result, { ...expected, now });
    for (const reason of found.discrepancies) {
      mismatch(reason);
    }
    for (const reason of found.warnings) {
      warn(reason);
    }
    if (!isRepeat && found.retry.length > 0) {
      row.reasons.push(...found.retry);
      pending.push(row);
      return "unverified" as const;
    }
    return isRepeat ? compareRetry({ pending, row, result }, found, { warn, mismatch }) : null;
  };
}
export function createEvaluator(
  { probes, warnings, discrepancies, pending }: ProbeSummary & { pending: ProbeReport[] },
  expected: HttpExpectation,
): (
  kind: ProbeReport["measurement"],
  measurement: Measurement,
  options: { now: number; isRepeat?: boolean },
) => void {
  const inspectHttp = httpInspector(pending, expected);
  function inspect(
    row: ProbeReport,
    result: Result,
    { now, isRepeat }: { now: number; isRepeat: boolean },
  ) {
    const kind = row.measurement;
    const warn = (message: string) => {
      row.reasons.push(message);
      warnings.push(place(row) + message);
    };
    const mismatch = (message: string) => {
      row.reasons.push(message);
      discrepancies.push(place(row) + message);
    };
    if (result.status !== "finished") {
      const code = text(result["rawOutput"])?.match(
        /\b(?:ETIMEDOUT|ECONN[A-Z]+|ENET[A-Z]+|EHOST[A-Z]+|timeout|timed out)\b/iu,
      )?.[0];
      warn(`probe did not complete the test (${code ?? row.status})`);
    } else if (kind === "dns" && result["statusCodeName"] !== "NOERROR") {
      warn(`resolver returned ${text(result["statusCodeName"]) ?? "?"}`);
    } else if (kind === "dns") {
      for (const reason of evaluateDnsProbe(result, warn)) {
        mismatch(reason);
      }
    } else {
      return inspectHttp({ row, result }, { warn, mismatch }, { isRepeat, now });
    }
    return null;
  }
  const evaluate = (
    kind: "dns" | "http",
    measurement: Measurement,
    { now, isRepeat = false }: { now: number; isRepeat?: boolean },
  ) => {
    const results = measurement.results ?? [];
    if (results.length === 0) {
      warnings.push(`Globalping ${kind} — no probes available`);
    }
    for (const { probe = {}, result = {} } of results) {
      const row = probeRow({ probe, result }, kind, now);
      probes.push(row);
      const retry = inspect(row, result, { now, isRepeat });
      if (retry !== null) {
        row.retry = retry;
      }
    }
  };

  return evaluate;
}
