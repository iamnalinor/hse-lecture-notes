import { resolveCname } from "node:dns/promises";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import type { HttpExpectation } from "./probe-checks.ts";

import { betterJudgeBundle, buildInfo, bundle, manifest } from "../integrity-paths.ts";
import { parseChecksums, siteChecks } from "./checksums.ts";
import {
  activeRelease,
  type BuildInfo,
  confirmBuildInfo,
  confirmCname,
  origin,
  type Release,
  verifyPagesSettings,
} from "./deployment.ts";
import { checkDomain, type DomainReport } from "./dns-checks.ts";
import { host } from "./dns-records.ts";
import { resolveRecords } from "./dns-transport.ts";
import { globalpingChecks } from "./globalping.ts";
import {
  confirmInvocation,
  hln,
  pagesWorkflow,
  verifyAttestation,
  verifyPublicPackage,
} from "./provenance.ts";
import { pause, remainingMs, retryNetwork, timeout, Unavailable } from "./retry.ts";
import { IntegrityMismatch } from "./site-fetch.ts";
import {
  args,
  cachedEntries,
  confirmStillActive,
  isCi,
  isGlobalping,
  isJson,
  line,
  mark,
  readFiles,
  readProof,
  recordProbes,
  report,
  state,
  summary,
  warn,
  writeReport,
} from "./verification-report.ts";

const { join } = path;

async function evidence(release: Release, temp: string, isReread: boolean) {
  const list = await readProof(`/${manifest}`, 4 * 1024 ** 2, isReread);
  report.observedManifest = list.digest;
  const attestation = await readProof(`/${bundle}`, 4 * 1024 ** 2, isReread);
  const listPath = join(temp, manifest);
  const bundlePath = join(temp, bundle);
  await Promise.all([Bun.write(listPath, list.bytes), Bun.write(bundlePath, attestation.bytes)]);
  try {
    const records = await verifyAttestation(listPath, bundlePath, {
      repo: hln,
      workflow: pagesWorkflow,
      commit: release.workflowSha,
    });
    confirmInvocation(records, release.run, release.attempt);
    report.expectedManifest = list.digest;
    return list;
  } catch (error) {
    if (error instanceof Unavailable) {
      throw error;
    }
    const message = error instanceof Error ? error.message : "unknown failure";
    throw new IntegrityMismatch(`Deployment freshness not confirmed. ${message}`, { cause: error });
  }
}

async function loadEvidence(release: Release, temp: string) {
  let mismatch: IntegrityMismatch | undefined;
  for (let attempt = 0; ; attempt++) {
    try {
      if (attempt > 0) {
        await confirmStillActive(release);
        await pause(5000 * attempt);
      }
      return await evidence(release, temp, attempt > 0);
    } catch (error) {
      if (!isCi || attempt === 2 || !(error instanceof IntegrityMismatch)) {
        throw mismatch ?? error;
      }
      mismatch ??= error;
      warn([error.message]);
    }
  }
}
async function verifyMetadata(entries: Map<string, string>, release: Release) {
  const metadata = await readProof(`/${buildInfo}`, 64 * 1024);
  const expected = entries.get(buildInfo);
  if (expected !== metadata.digest) {
    throw new IntegrityMismatch(
      `SHA-256 ${origin}/${buildInfo} — HTTP 200, expected ${expected}, received ${metadata.digest}`,
    );
  }
  let info: BuildInfo;
  try {
    info = JSON.parse(metadata.bytes.toString("utf8")) as BuildInfo;
  } catch {
    throw new Error(`Parsing ${origin}/${buildInfo} — HTTP 200, invalid JSON`);
  }
  confirmBuildInfo(info, release);
  const version = await readProof("/version.json", 64 * 1024);
  if (entries.get("version.json") !== version.digest) {
    throw new IntegrityMismatch(
      `SHA-256 ${origin}/version.json — HTTP 200, expected ${entries.get("version.json")}, received ${version.digest}`,
    );
  }
  return { version, info };
}
async function verifyBundle(
  { entries, temp }: { entries: Map<string, string>; temp: string },
  info: BuildInfo,
  release: Release,
) {
  const publicBundle = await readProof(`/${betterJudgeBundle}`, 4 * 1024 ** 2);
  const expectedBundle = entries.get(betterJudgeBundle);
  if (expectedBundle !== publicBundle.digest) {
    throw new IntegrityMismatch(
      `SHA-256 ${origin}/${betterJudgeBundle} — HTTP 200, expected ${expectedBundle}, received ${publicBundle.digest}`,
    );
  }
  const packageBundlePath = join(temp, betterJudgeBundle);
  await Bun.write(packageBundlePath, publicBundle.bytes);
  report.packageProof = await verifyPublicPackage(info.betterJudge, temp, packageBundlePath);
  report.build = {
    sourceSha: info.sourceSha,
    workflowSha: info.workflowSha,
    notesSha: info.notesSha,
    notesRun: info.notesRun,
    run: info.run,
    attempt: info.attempt,
    betterJudge: {
      version: info.betterJudge.version,
      release: info.betterJudge.release,
      source: info.betterJudge.source,
      digest: info.betterJudge.digest,
      integrity: info.betterJudge.integrity,
    },
  };
  line(
    `${mark} Build provenance  ${hln} · ${info.sourceSha} · run ${release.run}/${release.attempt}`,
  );
  line(`  Workflow ${info.workflowSha} · notes ${info.notesSha} · run ${info.notesRun}`);
  line(`${mark} Deployment        ${release.id} · ${release.utc}`);
  line(
    `${mark} Better Judge      ${info.betterJudge.version} · ${info.betterJudge.release} · ${info.betterJudge.source}`,
  );
}
async function initialize() {
  if (
    (!args.includes(origin) && !args.includes(`${origin}/`)) ||
    args.some((arg) => ![origin, `${origin}/`, "--json", "--verbose"].includes(arg))
  ) {
    throw new Error(`Usage: bun web/scripts/integrity/verify.ts ${origin} [--json] [--verbose]`);
  }
  line("HSE Lecture Notes   hse.nalinor.dev");
  await verifyAlias();
  return await verifyDomain();
}
async function verifyAlias() {
  const aliases = await retryNetwork(
    async () => await resolveRecords(host, async () => await resolveCname(host)),
  );
  report.dns = confirmCname(aliases);
  line(`${mark} GitHub Pages      CNAME hse.nalinor.dev → ${report.dns}`);
}
async function verifyDomain() {
  const domain = await checkDomain();
  report.domain = domain;
  warn(domain.warnings);
  if (domain.discrepancies.length > 0) {
    report.discrepancies.push(...domain.discrepancies);
    throw new IntegrityMismatch(domain.discrepancies.join("\n"));
  }
  line(
    `${mark} DNS               NS, DS, TTL ${domain.authoritative.map(({ ttl }) => ttl ?? "?").join("/")} · DoH responses: ${domain.views.length}, including ECS`,
  );
  if (domain.tlsStatus === "unverified") {
    throw new Unavailable("TLS — could not verify any of the five addresses");
  }
  line(
    `${mark} TLS               Let's Encrypt · ${domain.fingerprints.join(", ")} · server ${domain.server}`,
  );
  if (isCi) {
    await verifyPagesSettings();
    report.pagesSettings = "custom domain, enforced HTTPS and workflow source confirmed";
  } else {
    line("  Pages coverage    public DNS and deployments API");
  }
  return domain;
}
async function run(temp: string) {
  const domain = await initialize();
  const release = await activeRelease();
  report.release = release;
  const list = await loadEvidence(release, temp);
  await verifyContents({ domain, release, temp }, list);
}
async function verifyContents(
  { domain, release, temp }: { domain: DomainReport; release: Release; temp: string },
  list: Awaited<ReturnType<typeof evidence>>,
) {
  const entries = parseChecksums(list.bytes.toString("utf8"));
  const checks = siteChecks(entries);
  const { version, info } = await verifyMetadata(entries, release);
  const { previous, previousVersionDigest } = cachedEntries(release, list.digest);
  await withProbes(
    {
      fingerprints: domain.fingerprints,
      version: version.bytes,
      previousVersionDigest,
      deployedAt: Date.parse(release.utc),
      now: Date.now(),
    },
    async () => {
      await verifyBundle({ entries, temp }, info, release);
      line(`Checking ${checks.length} URLs.`);
      const next = await readFiles(checks, previous, release);
      // Validators of files that matched stay useful even if a later check fails.
      state.nextCache = {
        deployment: release.id,
        digest: list.digest,
        entries: next,
        versionDigest: version.digest,
        previousVersionDigest,
      };
      await finish(release, list.digest);
    },
  );
  summary(checks);
}

// Preserve evidence that the probes have already collected even if a file times out.
async function withProbes(expected: HttpExpectation, check: () => Promise<void>) {
  if (!isGlobalping) {
    await check();
    return;
  }
  const regional = new AbortController();
  const signal = AbortSignal.any([regional.signal, timeout()]);
  const probing = globalpingChecks(expected, { signal });
  try {
    await check();
  } catch (error) {
    regional.abort();
    throw error;
  } finally {
    recordProbes(await probing, signal.aborted);
  }
  if (report.discrepancies.length > 0) {
    throw new IntegrityMismatch(report.discrepancies.join("\n"));
  }
}

async function finish(release: Release, digest: string) {
  await confirmStillActive(release);
  const finalManifest = await readProof(`/${manifest}`, 4 * 1024 ** 2);
  report.observedManifest = finalManifest.digest;
  if (digest !== finalManifest.digest) {
    throw new IntegrityMismatch(
      `SHA-256 ${origin}/${manifest} — deployment freshness not confirmed: expected ${digest}, got ${finalManifest.digest}`,
    );
  }
}
const started = performance.now();
const temp = await mkdtemp(join(tmpdir(), "hln-verify-"));
try {
  await run(temp);
  remainingMs();
  report.status = "verified";
  report.lastSuccessfulCheck = new Date().toISOString();
} catch (error) {
  report.status =
    error instanceof Unavailable && report.discrepancies.length === 0 ? "unverified" : "mismatch";
  report.failed =
    error instanceof Error ? error.message : "Verification failed without further details";
  if (report.status === "mismatch" && report.discrepancies.length === 0) {
    report.discrepancies.push(report.failed);
  }
  if (!isJson) {
    console.error(
      report.status === "mismatch" ? "Mismatch" : "Verification incomplete",
      report.failed,
    );
    if (report.lastSuccessfulCheck !== null) {
      console.error("Last successful verification", report.lastSuccessfulCheck);
    }
  }
  process.exitCode = 1;
} finally {
  await writeReport(started);
  await rm(temp, { force: true, recursive: true });
}
