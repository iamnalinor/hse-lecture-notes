import type { SiteCheck } from "./checksums.ts";
import type { DomainReport } from "./dns-checks.ts";
import type { globalpingChecks } from "./globalping.ts";

import { activeRelease, type BuildInfo, origin, type Release } from "./deployment.ts";
import { hln } from "./provenance.ts";
import {
  checkFile,
  entryRereads,
  readEvidence,
  readEvidenceOnce,
  type Validator,
} from "./site-fetch.ts";
import { readInRounds } from "./site-rounds.ts";

export const args = process.argv.slice(2);
export const isJson = args.includes("--json");
const isVerbose = args.includes("--verbose");
const out = process.env["FRONTEND_VERIFY_REPORT"];
const event = process.env["GITHUB_EVENT_NAME"];
export const isCi =
  event === "workflow_dispatch" &&
  process.env["GITHUB_REPOSITORY"] === hln &&
  process.env["GITHUB_REF"] === "refs/heads/main";
const cachePath = isCi ? process.env["FRONTEND_VERIFY_CACHE"] : undefined;
export const isGlobalping = process.env["FRONTEND_VERIFY_GLOBALPING"] === "1";
const isColor = process.stdout.isTTY && process.env["NO_COLOR"] === undefined;
export const mark = isColor ? "\u{1B}[32m✓\u{1B}[0m" : "✓";
export const line = (value: string): void => {
  if (!isJson) {
    console.log(value);
  }
};
export const warn = (messages: string[]): void => {
  report.warnings.push(...messages);
  for (const message of messages) {
    line(`! ${message}`);
  }
};

export const report = {
  utc: new Date().toISOString(),
  status: "unverified" as "mismatch" | "unverified" | "verified",
  lastSuccessfulCheck: null as null | string,
  target: origin,
  verifierSha: Bun.spawnSync(["git", "rev-parse", "HEAD"], { stderr: "ignore" })
    .stdout.toString()
    .trim(),
  verifierRun: isCi
    ? `https://github.com/${hln}/actions/runs/${process.env["GITHUB_RUN_ID"]}`
    : null,
  pagesSettings: isCi ? "pending" : "public DNS and deployment API",
  dns: null as null | string,
  domain: null as DomainReport | null,
  globalping: null as Awaited<ReturnType<typeof globalpingChecks>> | null,
  release: null as null | Release,
  build: null as BuildInfo | null,
  packageProof: null as null | string,
  expectedManifest: null as null | string,
  observedManifest: null as null | string,
  files: [] as {
    path: string;
    status: number;
    mode: "304" | "bytes";
    transferred: null | number;
    lastFullRead?: string | undefined;
  }[],
  rereads: 0,
  discrepancies: [] as string[],
  warnings: [] as string[],
  failed: null as null | string,
  transmittedBytes: 0,
  decodedBytes: 0,
  unknownTransferSizes: 0,
  elapsedMs: 0,
};

type Cache = {
  deployment: number;
  digest: string;
  entries?: Record<string, Validator>;
  versionDigest: string;
  previousVersionDigest?: string | undefined;
  lastSuccessfulCheck?: null | string;
};

async function loadCache(): Promise<Cache | undefined> {
  if (cachePath === undefined || cachePath === "") {
    return;
  }
  try {
    const file = Bun.file(cachePath);
    if (file.size > 1024 ** 2) {
      return;
    }
    return (await file.json()) as Cache;
  } catch {
    // Missing or malformed cache entries force complete reads.
    return;
  }
}

const cache = await loadCache();
export const state: { nextCache?: Cache } = {};
report.lastSuccessfulCheck = cache?.lastSuccessfulCheck ?? null;

export async function confirmStillActive(release: Release): Promise<void> {
  const current = await activeRelease();
  if (
    current.id !== release.id ||
    current.run !== release.run ||
    current.attempt !== release.attempt
  ) {
    throw new Error(
      "GitHub Pages — deployment freshness not confirmed: deployment changed during verification",
    );
  }
}

function countBytes(result: { transferred: null | number; length: number }) {
  report.transmittedBytes += result.transferred ?? 0;
  report.decodedBytes += result.length;
  report.unknownTransferSizes += result.transferred === null ? 1 : 0;
}

export async function readProof(
  path: string,
  limit: number,
  isReread = false,
): ReturnType<typeof readEvidence> {
  // After a mismatch, each CDN reread gets a single fresh connection.
  const result = isReread
    ? await readEvidenceOnce(origin + path, limit, true)
    : await readEvidence(origin, path, limit);
  countBytes(result);
  return result;
}

export async function readFiles(
  checks: SiteCheck[],
  previous: Record<string, Validator>,
  release: Release,
): Promise<Record<string, Validator>> {
  const next = Object.create(null) as Record<string, Validator>;
  const reread = entryRereads(checks, previous);
  report.rereads = reread.size;
  await readInRounds(checks, {
    ...(isCi && {
      confirm: async () => {
        await confirmStillActive(release);
      },
    }),
    warn: (message) => {
      report.warnings.push(message);
      if (!isJson) {
        console.error(message);
      }
    },
    read: async (check, round) => {
      const cache =
        cachePath === undefined
          ? undefined
          : {
              previous: previous[check.path],
              reread: reread.has(check.path),
            };
      const result = await checkFile(origin, check, round === 0 ? cache : { fresh: true });
      if (result.validator !== undefined) {
        next[check.path] = result.validator;
      }
      logFile(check, result, checks.length);
    },
  });
  return next;
}

function logFile(check: SiteCheck, result: Awaited<ReturnType<typeof checkFile>>, total: number) {
  report.files.push({
    path: check.path,
    status: result.status,
    mode: result.status === 304 ? "304" : "bytes",
    transferred: result.transferred,
    lastFullRead:
      result.validator === undefined ? undefined : new Date(result.validator.readAt).toISOString(),
  });
  countBytes(result);
  if (!isVerbose && report.files.length % 50 !== 0 && report.files.length !== total) {
    return;
  }
  const details = isVerbose ? `  ${check.path}  HTTP ${result.status}` : "";
  line(`${report.files.length}/${total}${details}`);
}
export function recordProbes(
  probes: Awaited<ReturnType<typeof globalpingChecks>>,
  isAborted: boolean,
): void {
  report.globalping = probes;
  warn(probes.warnings);
  report.discrepancies.push(...probes.discrepancies);
  if (isAborted || probes.discrepancies.length > 0) {
    return;
  }
  const places = probes.probes.map(({ city, asn }) => `${city ?? "?"} AS${asn ?? "?"}`);
  line(
    `${mark} Globalping        ${places.length === 0 ? "no probes" : [...new Set(places)].join(", ")}`,
  );
}

export function summary(checks: SiteCheck[]): void {
  for (const [label, matches] of [
    ["HTML", /(?:\.html?|\/)$/iu],
    ["JavaScript", /\.[cm]?js$/iu],
    ["CSS", /\.css$/iu],
    ["WebAssembly", /\.wasm$/iu],
    ["Local runner", /^\/bj\/(?:runner|curl)\//u],
    ["Workers and Service Worker", /(?:\/sw\.js$|worker[^/]*\.js$)/iu],
    ["Manifests", /\.(?:json|webmanifest)$/iu],
  ] as const) {
    const total = checks.filter(({ path }) => matches.test(path)).length;
    line(`${mark} ${label}  ${total}/${total}`);
  }
  const conditional = report.files.filter((file) => file.mode === "304").length;
  line(
    conditional === 0
      ? "All verified files match the build."
      : `Compared ${report.files.length - conditional} files byte for byte (including ${report.rereads} entry point rereads). Validated ${conditional} via HTTP 304.`,
  );
}
export function cachedEntries(
  release: Release,
  digest: string,
): { previous: Record<string, Validator>; previousVersionDigest: string | undefined } {
  if (cache?.deployment === release.id && cache.digest === digest) {
    return { previous: cache.entries ?? {}, previousVersionDigest: cache.previousVersionDigest };
  }
  return {
    previous: {},
    previousVersionDigest:
      release.previousId !== undefined && cache?.deployment === release.previousId
        ? cache.versionDigest
        : undefined,
  };
}
export async function writeReport(started: number): Promise<void> {
  report.elapsedMs = Math.round(performance.now() - started);
  if (out !== undefined && out !== "") {
    await Bun.write(out, `${JSON.stringify(report, null, 2)}\n`);
  }
  if (isJson) {
    console.log(JSON.stringify(report, null, 2));
  }
  const { nextCache } = state;
  if (cachePath !== undefined && cachePath !== "" && nextCache !== undefined) {
    try {
      await Bun.write(
        cachePath,
        JSON.stringify({ ...nextCache, lastSuccessfulCheck: report.lastSuccessfulCheck }),
      );
    } catch {
      console.error("Could not save the verification cache");
    }
  }
}
