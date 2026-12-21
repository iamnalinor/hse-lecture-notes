import type { SiteCheck } from "./checksums.ts";
import type { DomainReport } from "./dns-checks.ts";
import type { globalpingChecks } from "./globalping.ts";

import { activeRelease, type BuildInfo, origin, type Release } from "./deployment.ts";
import { hln } from "./provenance.ts";
import {
  checkFile,
  entryRereads,
  IntegrityMismatch,
  readEvidence,
  type Validator,
} from "./site-fetch.ts";

const verificationBudget = AbortSignal.timeout(8 * 60_000);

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

export async function readProof(path: string, limit: number): ReturnType<typeof readEvidence> {
  const result = await readEvidence(origin, path, limit);
  countBytes(result);
  return result;
}

function validateRound(round: number, mismatches: string[], total: number) {
  if (verificationBudget.aborted) {
    throw new Error(
      `Site verification timed out after checking ${report.files.length}/${total} resources`,
    );
  }
  if (round === (isCi ? 2 : 0) && mismatches.length > 0) {
    report.discrepancies.push(...mismatches);
    throw new IntegrityMismatch(mismatches.join("\n"));
  }
  report.warnings.push(...mismatches);
}
export async function readFiles(
  checks: SiteCheck[],
  previous: Record<string, Validator>,
  release: Release,
): Promise<Record<string, Validator>> {
  const next = Object.create(null) as Record<string, Validator>;
  const reread = entryRereads(checks, previous);
  report.rereads = reread.size;
  let pending = checks;
  for (let round = 0; round < (isCi ? 3 : 1); round++) {
    const { failures, mismatches } = await readRound(pending, round, {
      previous,
      next,
      reread,
      total: checks.length,
    });
    validateRound(round, mismatches, checks.length);
    pending = failures;
    if (pending.length === 0) {
      return next;
    }
    if (!(isCi && round < 2)) {
      continue;
    }

    await confirmStillActive(release);
    await Bun.sleep(5000 * (round + 1));
  }
  throw new Error(
    `Checked ${report.files.length}/${checks.length} resources. Could not verify ${pending.length}`,
  );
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
function reportFailure(error: unknown, check: SiteCheck, mismatches: string[]) {
  const message =
    error instanceof Error ? error.message : `Checking ${check.path} — unknown failure`;
  if (error instanceof IntegrityMismatch) {
    mismatches.push(message);
  } else {
    report.warnings.push(message);
  }
  if (!isJson) {
    console.error(message);
  }
}
async function readRound(
  pending: SiteCheck[],
  round: number,
  {
    previous,
    next: validators,
    reread,
    total,
  }: {
    previous: Record<string, Validator>;
    next: Record<string, Validator>;
    reread: Set<string>;
    total: number;
  },
) {
  const failures: SiteCheck[] = [];
  const mismatches: string[] = [];
  let cursor = 0;
  const worker = async () => {
    while (cursor < pending.length) {
      if (verificationBudget.aborted) {
        return;
      }
      const check = pending[cursor++];
      if (check === undefined) {
        return;
      }
      await checkOne(check);
    }
  };
  async function checkOne(check: SiteCheck) {
    try {
      const options =
        round === 0 ? { previous: previous[check.path], reread: reread.has(check.path) } : {};
      const result = await checkFile(origin, check, cachePath === undefined ? undefined : options);
      if (result.validator !== undefined) {
        Object.assign(validators, { [check.path]: result.validator });
      }
      logFile(check, result, total);
    } catch (error) {
      reportFailure(error, check, mismatches);
      failures.push(check);
    }
  }
  await Promise.all(Array.from({ length: 4 }, worker));
  return { failures, mismatches };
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
