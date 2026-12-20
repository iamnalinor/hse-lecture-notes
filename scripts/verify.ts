import { resolveCname } from "node:dns/promises";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { betterJudgeBundle, buildInfo, bundle, manifest } from "../web/scripts/integrity-paths.ts";
import { parseChecksums, siteChecks, type SiteCheck } from "./frontend-integrity/checksums.ts";
import {
  activeRelease,
  confirmBuildInfo,
  confirmCname,
  origin,
  verifyPagesSettings,
  type BuildInfo,
  type Release,
} from "./frontend-integrity/deployment.ts";
import {
  confirmInvocation,
  hln,
  pagesWorkflow,
  verifyAttestation,
  verifyPublicPackage,
} from "./frontend-integrity/provenance.ts";
import { checkDomain, type DomainReport } from "./frontend-integrity/dns-checks.ts";
import { globalpingChecks } from "./frontend-integrity/globalping.ts";
import {
  checkFile,
  IntegrityMismatch,
  networkReason,
  readEvidence,
  entryRereads,
  type Validator,
} from "./frontend-integrity/site-fetch.ts";

const regional = new AbortController();
const verificationBudget = AbortSignal.timeout(8 * 60_000);

const args = process.argv.slice(2);
const json = args.includes("--json");
const verbose = args.includes("--verbose");
const out = process.env["FRONTEND_VERIFY_REPORT"];
const event = process.env["GITHUB_EVENT_NAME"];
const ci =
  (event === "workflow_dispatch" || event === "schedule") &&
  process.env["GITHUB_REPOSITORY"] === hln &&
  process.env["GITHUB_REF"] === "refs/heads/main";
const cachePath = ci ? process.env["FRONTEND_VERIFY_CACHE"] : undefined;
const globalping = process.env["FRONTEND_VERIFY_GLOBALPING"] === "1";
const color = process.stdout.isTTY && process.env["NO_COLOR"] === undefined;
const status = (mark: string) => (color ? `\u001b[32m${mark}\u001b[0m` : mark);
const line = (value: string) => {
  if (!json) console.log(value);
};
const warn = (messages: string[]) => {
  report.warnings.push(...messages);
  for (const message of messages) line(`! ${message}`);
};

const report = {
  utc: new Date().toISOString(),
  status: "unverified" as "verified" | "unverified" | "mismatch",
  lastSuccessfulCheck: null as string | null,
  target: origin,
  verifierSha: Bun.spawnSync(["git", "rev-parse", "HEAD"], { stderr: "ignore" })
    .stdout.toString()
    .trim(),
  verifierRun: ci ? `https://github.com/${hln}/actions/runs/${process.env["GITHUB_RUN_ID"]}` : null,
  pagesSettings: ci ? "pending" : "public DNS and deployment API",
  dns: null as string | null,
  domain: null as DomainReport | null,
  globalping: null as Awaited<ReturnType<typeof globalpingChecks>> | null,
  release: null as Release | null,
  build: null as BuildInfo | null,
  packageProof: null as string | null,
  expectedManifest: null as string | null,
  observedManifest: null as string | null,
  files: [] as {
    path: string;
    status: number;
    mode: "bytes" | "304";
    transferred: number | null;
    lastFullRead?: string | undefined;
  }[],
  rereads: 0,
  discrepancies: [] as string[],
  warnings: [] as string[],
  failed: null as string | null,
  transmittedBytes: 0,
  decodedBytes: 0,
  unknownTransferSizes: 0,
  elapsedMs: 0,
};

type Cache = {
  deployment: number;
  digest: string;
  entries: Record<string, Validator>;
  versionDigest: string;
  previousVersionDigest?: string | undefined;
  lastSuccessfulCheck?: string | null;
};

async function loadCache(): Promise<Cache | undefined> {
  if (!cachePath) return;
  try {
    const file = Bun.file(cachePath);
    if (file.size > 1024 ** 2) return;
    return (await file.json()) as Cache;
  } catch {
    // Missing or malformed cache entries force complete reads.
    return;
  }
}

const cache = await loadCache();
let nextCache: Cache | undefined;
report.lastSuccessfulCheck = cache?.lastSuccessfulCheck ?? null;

async function confirmStillActive(release: Release) {
  const current = await activeRelease();
  if (
    current.id !== release.id ||
    current.run !== release.run ||
    current.attempt !== release.attempt
  ) {
    throw new Error(
      "GitHub Pages — актуальность не подтверждена: деплой сменился во время проверки",
    );
  }
}

function countBytes(result: { transferred: number | null; length: number }) {
  report.transmittedBytes += result.transferred ?? 0;
  report.decodedBytes += result.length;
  report.unknownTransferSizes += result.transferred === null ? 1 : 0;
}

async function readProof(path: string, limit: number) {
  const result = await readEvidence(origin, path, limit);
  countBytes(result);
  return result;
}

async function evidence(release: Release, temp: string) {
  try {
    const list = await readProof("/" + manifest, 4 * 1024 ** 2);
    report.observedManifest = list.digest;
    const attestation = await readProof("/" + bundle, 4 * 1024 ** 2);
    const listPath = join(temp, manifest);
    const bundlePath = join(temp, bundle);
    await Bun.write(listPath, list.bytes);
    await Bun.write(bundlePath, attestation.bytes);
    const records = await verifyAttestation(
      listPath,
      bundlePath,
      hln,
      pagesWorkflow,
      release.workflowSha,
    );
    confirmInvocation(records, release.run, release.attempt);
    report.expectedManifest = list.digest;
    return list;
  } catch (error) {
    const message = error instanceof Error ? error.message : "неизвестный сбой";
    throw new Error(`Актуальность не подтверждена. ${message}`);
  }
}

async function readFiles(checks: SiteCheck[], previous: Record<string, Validator>) {
  const next = Object.create(null) as Record<string, Validator>;
  const reread = entryRereads(checks, previous);
  report.rereads = reread.size;
  let pending = checks;
  for (let round = 0; round < (ci ? 3 : 1); round++) {
    const failures: SiteCheck[] = [];
    const mismatches: string[] = [];
    let cursor = 0;
    const worker = async () => {
      while (cursor < pending.length) {
        if (verificationBudget.aborted) return;
        const check = pending[cursor++];
        if (!check) return;
        try {
          const result = await checkFile(
            origin,
            check,
            cachePath === undefined
              ? undefined
              : round === 0
                ? { previous: previous[check.path], reread: reread.has(check.path) }
                : {},
          );
          if (result.validator) next[check.path] = result.validator;
          report.files.push({
            path: check.path,
            status: result.status,
            mode: result.status === 304 ? "304" : "bytes",
            transferred: result.transferred,
            lastFullRead: result.validator && new Date(result.validator.readAt).toISOString(),
          });
          countBytes(result);
          if (verbose || report.files.length % 50 === 0 || report.files.length === checks.length) {
            line(
              `${report.files.length}/${checks.length}${verbose ? "  " + check.path + "  HTTP " + result.status : ""}`,
            );
          }
        } catch (error) {
          const message =
            error instanceof Error ? error.message : `Проверка ${check.path} — неизвестный сбой`;
          if (error instanceof IntegrityMismatch) mismatches.push(message);
          else report.warnings.push(message);
          if (!json) console.error(message);
          failures.push(check);
        }
      }
    };
    await Promise.all(Array.from({ length: 4 }, worker));
    if (verificationBudget.aborted) {
      throw new Error(
        `Проверка сайта — истекло общее время ожидания. Проверено ${report.files.length}/${checks.length}`,
      );
    }
    if (round === (ci ? 2 : 0) && mismatches.length) {
      report.discrepancies.push(...mismatches);
      throw new IntegrityMismatch(mismatches.join("\n"));
    }
    report.warnings.push(...mismatches);
    pending = failures;
    if (pending.length === 0) return next;
    if (ci && round < 2) {
      await confirmStillActive(report.release!);
      await Bun.sleep(5_000 * (round + 1));
    }
  }
  throw new Error(
    `Проверено ${report.files.length}/${checks.length}. Не удалось проверить: ${pending.length}`,
  );
}

async function run(temp: string) {
  if (
    (!args.includes(origin) && !args.includes(origin + "/")) ||
    args.some((arg) => ![origin, origin + "/", "--json", "--verbose"].includes(arg))
  ) {
    throw new Error(`Использование: bun run verify ${origin} [--json] [--verbose]`);
  }
  line("HSE Lecture Notes   hse.nalinor.dev");
  let aliases: string[];
  let dnsTimer: ReturnType<typeof setTimeout> | undefined;
  try {
    aliases = await Promise.race([
      resolveCname("hse.nalinor.dev"),
      new Promise<never>((_, reject) => {
        dnsTimer = setTimeout(() => reject(new DOMException("", "TimeoutError")), 5_000);
      }),
    ]);
  } catch (error) {
    throw new Error(`Проверка CNAME hse.nalinor.dev — ${networkReason(error)}`);
  } finally {
    clearTimeout(dnsTimer);
  }
  report.dns = confirmCname(aliases);
  line(`${status("✓")} GitHub Pages      CNAME hse.nalinor.dev → ${report.dns}`);
  const domain = await checkDomain();
  report.domain = domain;
  warn(domain.warnings);
  if (domain.discrepancies.length > 0) {
    report.discrepancies.push(...domain.discrepancies);
    throw new IntegrityMismatch(domain.discrepancies.join("\n"));
  }
  line(
    `${status("✓")} DNS               NS, DS, TTL ${domain.authoritative.map(({ ttl }) => ttl ?? "?").join("/")} · ответов DoH: ${domain.views.length}, включая ECS`,
  );
  if (domain.tlsStatus === "unverified") {
    throw new Error("TLS — не удалось проверить ни один из пяти адресов");
  }
  line(`${status("✓")} TLS               Let's Encrypt · ${domain.fingerprints.join(", ")} · server ${domain.server}`);
  if (ci) {
    await verifyPagesSettings();
    report.pagesSettings = "custom domain, enforced HTTPS and workflow source confirmed";
  } else {
    line("  Охват Pages       публичные DNS и API деплоев");
  }
  const release = await activeRelease();
  report.release = release;
  let list;
  for (let attempt = 0; ; attempt++) {
    try {
      list = await evidence(release, temp);
      break;
    } catch (error) {
      if (!ci || attempt === 2) throw error;
      const message = (error as Error).message;
      report.warnings.push(message);
      if (!json) console.error(message);
      await confirmStillActive(release);
      await Bun.sleep(5_000 * (attempt + 1));
    }
  }
  const entries = parseChecksums(list.bytes.toString("utf8"));
  const checks = siteChecks(entries);
  const metadata = await readProof("/" + buildInfo, 64 * 1024);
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
    throw new Error(`Разбор ${origin}/${buildInfo} — HTTP 200, некорректный JSON`);
  }
  confirmBuildInfo(info, release);
  const version = await readProof("/version.json", 64 * 1024);
  if (entries.get("version.json") !== version.digest) {
    throw new IntegrityMismatch(
      `SHA-256 ${origin}/version.json — HTTP 200, expected ${entries.get("version.json")}, received ${version.digest}`,
    );
  }
  const reusable = cache?.deployment === release.id && cache.digest === list.digest;
  const previousVersionDigest = reusable ? cache.previousVersionDigest :
    release.previousId !== undefined && cache?.deployment === release.previousId ? cache.versionDigest : undefined;
  // Probes run concurrently. A main check failure cancels their fetches and timers.
  const probing = globalping
    ? globalpingChecks({
        fingerprints: domain.fingerprints,
        version: version.bytes,
        previousVersionDigest,
        deployedAt: Date.parse(release.utc),
        now: Date.now(),
      }, { signal: regional.signal })
    : null;
  const publicBundle = await readProof("/" + betterJudgeBundle, 4 * 1024 ** 2);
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
    `${status("✓")} Build provenance  ${hln} · ${info.sourceSha} · run ${release.run}/${release.attempt}`,
  );
  line(`  Workflow ${info.workflowSha} · конспекты ${info.notesSha} · run ${info.notesRun}`);
  line(`${status("✓")} Deployment        ${release.id} · ${release.utc}`);
  line(
    `${status("✓")} Better Judge      ${info.betterJudge.version} · ${info.betterJudge.release} · ${info.betterJudge.source}`,
  );
  line(`Проверяем ${checks.length} URL.`);
  const previous = reusable ? cache.entries ?? {} : {};
  const next = await readFiles(checks, previous);
  // Validators of files that matched stay useful even if a later check fails.
  nextCache = {
    deployment: release.id,
    digest: list.digest,
    entries: next,
    versionDigest: version.digest,
    previousVersionDigest,
  };
  await confirmStillActive(release);
  const finalManifest = await readProof("/" + manifest, 4 * 1024 ** 2);
  report.observedManifest = finalManifest.digest;
  if (list.digest !== finalManifest.digest) {
    throw new IntegrityMismatch(
      `SHA-256 ${origin}/${manifest} — актуальность не подтверждена: ожидался ${list.digest}, получен ${finalManifest.digest}`,
    );
  }
  if (probing) {
    const probes = await probing;
    report.globalping = probes;
    warn(probes.warnings);
    if (probes.discrepancies.length > 0) {
      report.discrepancies.push(...probes.discrepancies);
      throw new IntegrityMismatch(probes.discrepancies.join("\n"));
    }
    const places = probes.probes.map(({ city, asn }) => `${city ?? "?"} AS${asn ?? "?"}`);
    line(`${status("✓")} Globalping        ${[...new Set(places)].join(", ") || "нет проб"}`);
  }
  for (const [label, matches] of [
    ["HTML", /(?:\.html?|\/)$/iu],
    ["JavaScript", /\.[cm]?js$/iu],
    ["CSS", /\.css$/iu],
    ["WebAssembly", /\.wasm$/iu],
    ["Local runner", /^\/bj\/(?:runner|curl)\//u],
    ["Workers и Service Worker", /(?:\/sw\.js$|worker[^/]*\.js$)/iu],
    ["Манифесты", /\.(?:json|webmanifest)$/iu],
  ] as const) {
    const total = checks.filter(({ path }) => matches.test(path)).length;
    line(`${status("✓")} ${label}  ${total}/${total}`);
  }
  const conditional = report.files.filter((file) => file.mode === "304").length;
  line(
    conditional === 0
      ? "Все проверенные файлы совпали со сборкой."
      : `По байтам сверено ${report.files.length - conditional} (из них выборочно перечитано ${report.rereads}), по HTTP 304 — ${conditional}.`,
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
    error instanceof Error ? error.message : "Ошибка проверки без дополнительной диагностики";
  if (report.status === "mismatch" && !report.discrepancies.length) report.discrepancies.push(report.failed);
  if (!json) {
    console.error(report.status === "mismatch" ? "Расхождение" : "Не удалось проверить", report.failed);
    if (report.lastSuccessfulCheck) console.error("Последняя успешная проверка", report.lastSuccessfulCheck);
  }
  process.exitCode = 1;
} finally {
  report.elapsedMs = Math.round(performance.now() - started);
  if (out) await Bun.write(out, JSON.stringify(report, null, 2) + "\n");
  if (json) console.log(JSON.stringify(report, null, 2));
  if (cachePath && nextCache) {
    await Bun.write(cachePath, JSON.stringify({ ...nextCache, lastSuccessfulCheck: report.lastSuccessfulCheck }))
      .catch(() => console.error("Не удалось сохранить кеш проверки"));
  }
  await rm(temp, { force: true, recursive: true });
}
