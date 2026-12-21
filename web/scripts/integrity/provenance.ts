import { Buffer } from "node:buffer";
import path from "node:path";

import { boundedRead, cancelBody, networkReason } from "./site-fetch.ts";

const { join } = path;

export const hln = "iamnalinor/hse-lecture-notes";
export const bj = "iamnalinor/better-judge";
export const bjPackage = "@iamnalinor/better-judge";
export const bjWorkflow = ".github/workflows/publish.yml";
export const pagesWorkflow = ".github/workflows/pages.yml";
export const sha = /^[a-f0-9]{40}$/u;
export const sha256 = /^[a-f0-9]{64}$/u;
export const sha512 = /^sha512-[A-Za-z0-9+/]{85}[AQgw]==$/u;
const isVersionNumber = (value: string) => /^(?:0|[1-9]\d*)$/u.test(value);
function isPrerelease(value: string) {
  return (
    /^[\w-]+$/u.test(value) &&
    !value.includes("_") &&
    (/[A-Za-z-]/u.test(value) || isVersionNumber(value))
  );
}
export function isExactPackageVersion(value: unknown): value is string {
  if (typeof value !== "string") {
    return false;
  }
  const [version = "", ...suffix] = value.split("-");
  const parts = version.split(".");
  return (
    parts.length === 3 &&
    parts.every((part) => isVersionNumber(part)) &&
    (suffix.length === 0 ||
      suffix
        .join("-")
        .split(".")
        .every((part) => isPrerelease(part)))
  );
}
type Verification = {
  attestation?: { bundle?: unknown };
  verificationResult?: {
    signature?: { certificate?: { runInvocationURI?: string } };
    statement?: { subject?: { digest?: { sha256?: string } }[] };
  };
};

export function confirmInvocation(records: Verification[], runId: number, attempt: number): void {
  const expected = `https://github.com/${hln}/actions/runs/${runId}/attempts/${attempt}`;
  if (
    records.every(
      ({ verificationResult }) =>
        verificationResult?.signature?.certificate?.runInvocationURI !== expected,
    )
  ) {
    throw new Error(
      `SHA256SUMS verification — deployment freshness not confirmed: certificate does not match run ${runId}, attempt ${attempt}`,
    );
  }
}

export async function github<T>(path: string): Promise<T> {
  const url = `https://api.github.com${path}`;
  const resource = url.split("?", 1)[0];
  const headers = new Headers({
    Accept: "application/vnd.github+json",
    "Cache-Control": "no-cache",
  });
  const token = [process.env["GH_TOKEN"], process.env["GITHUB_TOKEN"]].find(
    (value) => value !== undefined && value !== "",
  );
  if (typeof token === "string") {
    headers.set("Authorization", `Bearer ${token}`);
  }
  return await githubResponse<T>(url, headers, resource);
}
async function githubResponse<T>(url: string, headers: Headers, resource: string | undefined) {
  let response: Response;
  try {
    response = await fetch(url, {
      headers,
      redirect: "manual",
      signal: AbortSignal.timeout(15_000),
    });
  } catch (error) {
    throw new Error(`GitHub API ${resource} — ${networkReason(error)}`, { cause: error });
  }
  if (!response.ok) {
    await cancelBody(response.body);
    throw new Error(`GitHub API ${resource} — HTTP ${response.status}`);
  }
  try {
    const result = await boundedRead(response, 4 * 1024 ** 2, true);
    return JSON.parse(result.bytes.toString("utf8")) as T;
  } catch (error) {
    throw new Error(`GitHub API ${resource} — HTTP ${response.status}, ${githubReason(error)}`, {
      cause: error,
    });
  }
}

function githubReason(error: unknown) {
  if (error instanceof SyntaxError) {
    return "invalid JSON";
  }
  return error instanceof RangeError ? error.message : networkReason(error);
}
export function cliFailure(stderr: string, exitCode: null | number): string {
  const status =
    /(?:HTTP\s+|status code:?\s*|npm (?:error|ERR!) code E)([1-5]\d\d)\b/iu.exec(stderr)?.[1] ??
    /^error: (?:GET|HEAD) https:\/\/\S+ - ([1-5]\d\d)\b/imu.exec(stderr)?.[1];
  if (status !== undefined) {
    return `HTTP ${status}`;
  }
  const code = /^npm (?:error|ERR!) code (E[A-Z_]{2,30})$/mu.exec(stderr)?.[1];
  if (code !== undefined) {
    return code;
  }
  for (const [pattern, reason] of [
    [/no attestations found/iu, "no attestations found"],
    [
      /failed to verify|verification failed|policy criteria/iu,
      "signature or provenance policy verification failed",
    ],
    [
      /unknown flag|unknown command/iu,
      "installed gh version does not support the verification flags",
    ],
    [/auth login|authentication required/iu, "GitHub CLI authentication required"],
    [/timeout|timed out|deadline exceeded/iu, "request timed out"],
  ] as const) {
    if (pattern.test(stderr)) {
      return reason;
    }
  }
  return `exit code ${exitCode ?? "unavailable"}`;
}

export async function verifyAttestation(
  file: string,
  bundlePath: string | undefined,
  { repo, workflow, commit }: { repo: string; workflow: string; commit: string },
): Promise<Verification[]> {
  const operation = `Attestation verification for ${repo}/${file.split("/").at(-1)}`;
  if (!sha.test(commit)) {
    throw new Error(`${operation} — invalid release commit SHA`);
  }
  const ghPath = Bun.which("gh", { PATH: process.env["PATH"] ?? "" });
  if (ghPath === null) {
    throw new Error(`${operation} — GitHub CLI (gh) is not installed`);
  }
  const gh = Bun.spawn(
    [
      ghPath,
      "attestation",
      "verify",
      file,
      "--hostname",
      "github.com",
      "--repo",
      repo,
      "--signer-workflow",
      `${repo}/${workflow}`,
      "--source-ref",
      "refs/heads/main",
      "--source-digest",
      commit,
      "--signer-digest",
      commit,
      "--deny-self-hosted-runners",
      "--format",
      "json",
      ...(bundlePath === undefined ? [] : ["--bundle", bundlePath]),
    ],
    {
      stdout: "pipe",
      stderr: "pipe",
      signal: AbortSignal.timeout(55_000),
    },
  );
  const [exit, stdout, stderr] = await Promise.all([
    gh.exited,
    new Response(gh.stdout).text(),
    new Response(gh.stderr).text(),
  ]);
  if (exit !== 0) {
    throw new Error(`${operation} at ${commit} via ${workflow} — ${cliFailure(stderr, exit)}`);
  }
  return parseAttestations(stdout, operation);
}
function parseAttestations(stdout: string, operation: string) {
  try {
    const records: unknown = JSON.parse(stdout);
    if (!Array.isArray(records) || records.length === 0) {
      throw new Error("Missing attestations");
    }
    return records as Verification[];
  } catch {
    throw new Error(`${operation} — gh returned no verified attestation`);
  }
}

export type BetterJudge = {
  version: string;
  digest: string;
  integrity: string;
  release: string;
  source: string;
};
export function validatePackageProof(proof: BetterJudge | null | undefined): void {
  if (proof === null || proof === undefined || !isExactPackageVersion(proof.version)) {
    throw new Error("Better Judge verification — missing exact package version in metadata");
  }
  validateDigests(proof);
  if (typeof proof.release !== "string" || !sha.test(proof.release)) {
    throw new Error("Better Judge verification — invalid release commit SHA in metadata");
  }
  if (
    typeof proof.source !== "string" ||
    !sha.test(proof.source) ||
    proof.release === proof.source
  ) {
    throw new Error(
      "Better Judge verification — metadata must specify a separate source commit SHA",
    );
  }
}

export function packageChecksums(proof: BetterJudge): string {
  return `${proof.digest}  better-judge.tgz\n`;
}

export async function confirmReleaseSource(proof: BetterJudge): Promise<void> {
  const release = await github<null | { sha: string; parents?: { sha: string }[] }>(
    `/repos/${bj}/commits/${proof.release}`,
  );
  if (release?.sha !== proof.release || release.parents?.[0]?.sha !== proof.source) {
    throw new Error(
      "Better Judge verification — first parent of the release commit does not match the source SHA",
    );
  }
}

async function confirmReleaseVersion(proof: BetterJudge) {
  const resource = "packages/better-judge/package.json";
  // The package attestation has already bound the archive to this commit.
  const file = await github<null | { type: string; encoding: string; content: string }>(
    `/repos/${bj}/contents/${resource}?ref=${proof.release}`,
  );
  const operation = `Better Judge verification — ${resource} at release commit ${proof.release}`;
  if (file?.type !== "file" || file.encoding !== "base64" || typeof file.content !== "string") {
    throw new Error(`${operation}: GitHub did not return base64-encoded file contents`);
  }
  let manifest: null | { name?: unknown; version?: unknown };
  try {
    manifest = JSON.parse(Buffer.from(file.content, "base64").toString("utf8")) as typeof manifest;
  } catch {
    throw new Error(`${operation}: invalid JSON`);
  }
  if (manifest?.name !== bjPackage || !isExactPackageVersion(manifest.version)) {
    throw new Error(`${operation}: invalid package name or missing exact version`);
  }
  if (manifest.version !== proof.version) {
    throw new Error(
      `${operation}: version ${manifest.version} does not match build version ${proof.version}`,
    );
  }
}

export async function verifyPublicPackage(
  proof: BetterJudge,
  dir: string,
  bundlePath: string,
): Promise<string> {
  validatePackageProof(proof);
  const local = join(dir, "better-judge-SHA256SUMS");
  const checksums = packageChecksums(proof);
  await Bun.write(local, checksums);
  const digest = Bun.SHA256.hash(checksums, "hex");
  const url = `/repos/${bj}/attestations/sha256:${digest}`;
  const records = await verifyAttestation(local, bundlePath, {
    repo: bj,
    workflow: bjWorkflow,
    commit: proof.release,
  });
  if (
    records.every(
      ({ verificationResult }) =>
        verificationResult?.statement?.subject?.some(
          (subject) => subject.digest?.sha256 === proof.digest,
        ) !== true,
    )
  ) {
    throw new Error(
      "Better Judge verification — signed statement does not contain the archive SHA-256",
    );
  }
  await confirmReleaseSource(proof);
  await confirmReleaseVersion(proof);
  return `https://api.github.com${url}`;
}
function validateDigests(proof: BetterJudge) {
  if (typeof proof.digest !== "string" || !sha256.test(proof.digest)) {
    throw new Error("Better Judge verification — invalid archive SHA-256 in metadata");
  }
  if (typeof proof.integrity !== "string" || !sha512.test(proof.integrity)) {
    throw new Error("Better Judge verification — invalid archive SHA-512 in metadata");
  }
}
