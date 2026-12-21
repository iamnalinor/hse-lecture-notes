import { resolveCname } from "node:dns/promises";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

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
import { globalpingChecks } from "./globalping.ts";
import {
  confirmInvocation,
  hln,
  pagesWorkflow,
  verifyAttestation,
  verifyPublicPackage,
} from "./provenance.ts";
import { IntegrityMismatch, networkReason } from "./site-fetch.ts";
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
  report,
  state,
  summary,
  warn,
  writeReport,
} from "./verification-report.ts";

const { join } = path;

const regional = new AbortController();
async function evidence(release: Release, temp: string) {
  try {
    const list = await readProof(`/${manifest}`, 4 * 1024 ** 2);
    report.observedManifest = list.digest;
    const attestation = await readProof(`/${bundle}`, 4 * 1024 ** 2);
    const listPath = join(temp, manifest);
    const bundlePath = join(temp, bundle);
    await Bun.write(listPath, list.bytes);
    await Bun.write(bundlePath, attestation.bytes);
    const records = await verifyAttestation(listPath, bundlePath, {
      repo: hln,
      workflow: pagesWorkflow,
      commit: release.workflowSha,
    });
    confirmInvocation(records, release.run, release.attempt);
    report.expectedManifest = list.digest;
    return list;
  } catch (error) {
    const message = error instanceof Error ? error.message : "unknown failure";
    throw new Error(`Deployment freshness not confirmed. ${message}`, { cause: error });
  }
}

async function loadEvidence(release: Release, temp: string) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await evidence(release, temp);
    } catch (error) {
      if (!isCi || attempt === 2) {
        throw error;
      }
      const message = (error as Error).message;
      report.warnings.push(message);
      if (!isJson) {
        console.error(message);
      }
      await confirmStillActive(release);
      await Bun.sleep(5000 * (attempt + 1));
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
  let aliases: string[];
  let dnsTimer: ReturnType<typeof setTimeout> | undefined;
  try {
    aliases = await Promise.race([
      resolveCname("hse.nalinor.dev"),
      new Promise<never>((_resolve, reject) => {
        dnsTimer = setTimeout(() => {
          reject(new DOMException("", "TimeoutError"));
        }, 5000);
      }),
    ]);
  } catch (error) {
    throw new Error(`CNAME check for hse.nalinor.dev — ${networkReason(error)}`, { cause: error });
  } finally {
    clearTimeout(dnsTimer);
  }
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
    throw new Error("TLS — could not verify any of the five addresses");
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
  // Probes run concurrently. A main check failure cancels their fetches and timers.
  const probing = isGlobalping
    ? globalpingChecks(
        {
          fingerprints: domain.fingerprints,
          version: version.bytes,
          previousVersionDigest,
          deployedAt: Date.parse(release.utc),
          now: Date.now(),
        },
        { signal: regional.signal },
      )
    : null;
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
  await finish(release, list.digest, probing);
  summary(checks);
}
async function finish(
  release: Release,
  digest: string,
  probing: null | ReturnType<typeof globalpingChecks>,
) {
  await confirmStillActive(release);
  const finalManifest = await readProof(`/${manifest}`, 4 * 1024 ** 2);
  report.observedManifest = finalManifest.digest;
  if (digest !== finalManifest.digest) {
    throw new IntegrityMismatch(
      `SHA-256 ${origin}/${manifest} — deployment freshness not confirmed: expected ${digest}, got ${finalManifest.digest}`,
    );
  }
  if (probing === null) {
    return;
  }
  const probes = await probing;
  report.globalping = probes;
  warn(probes.warnings);
  if (probes.discrepancies.length > 0) {
    report.discrepancies.push(...probes.discrepancies);
    throw new IntegrityMismatch(probes.discrepancies.join("\n"));
  }
  const places = probes.probes.map(({ city, asn }) => `${city ?? "?"} AS${asn ?? "?"}`);
  line(
    `${mark} Globalping        ${places.length === 0 ? "no probes" : [...new Set(places)].join(", ")}`,
  );
}
const started = performance.now();
const temp = await mkdtemp(join(tmpdir(), "hln-verify-"));
try {
  await run(temp);
  report.status = "verified";
  report.lastSuccessfulCheck = new Date().toISOString();
} catch (error) {
  regional.abort();
  report.status = error instanceof IntegrityMismatch ? "mismatch" : "unverified";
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
