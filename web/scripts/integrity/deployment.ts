import { github } from "./github.ts";
import { type BetterJudge, hln, pagesWorkflow, sha } from "./provenance.ts";
import { IntegrityMismatch } from "./site-fetch.ts";

export const origin = "https://hse.nalinor.dev";
const api = `/repos/${hln}`;

export function confirmCname(aliases: string[]): string {
  const expected = "iamnalinor.github.io";
  if (aliases.length !== 1 || aliases[0]?.toLowerCase().replace(/\.$/u, "") !== expected) {
    throw new IntegrityMismatch(
      `CNAME check for hse.nalinor.dev — expected exactly one DNS alias pointing to ${expected}`,
    );
  }
  return expected;
}

export type Release = {
  previousId?: number | undefined;
  id: number;
  run: number;
  attempt: number;
  workflowSha: string;
  utc: string;
};
export type BuildInfo = {
  sourceSha: string;
  workflowSha: string;
  run: number;
  attempt: number;
  notesSha: string;
  notesRun: number;
  betterJudge: BetterJudge;
};

const isPositive = (id: number) => Number.isSafeInteger(id) && id > 0;
const failFreshnessCheck = (reason: string): never => {
  throw new Error(`GitHub Pages check — deployment freshness not confirmed: ${reason}`);
};

type Job = {
  id: number;
  run_id: number;
  run_attempt: number;
  head_sha: string;
  name: string;
  conclusion: string;
};
type Status = { state: string; log_url?: string; environment_url: string; created_at: string };
type Deployment = { id: number; sha: string; ref: string; task: string };
function deploymentMatch(url = "") {
  const logPrefix = `https://github.com/${hln}/actions/runs/`;
  return url.startsWith(logPrefix)
    ? /^(\d+)\/job\/(\d+)$/u.exec(url.slice(logPrefix.length))
    : null;
}
function deploymentIds(status: Status, deployment: Deployment) {
  const match = deploymentMatch(status.log_url);
  if (
    match === null ||
    status.environment_url !== `${origin}/` ||
    deployment.ref !== "main" ||
    deployment.task !== "deploy" ||
    !sha.test(deployment.sha) ||
    !Number.isFinite(Date.parse(status.created_at))
  ) {
    return failFreshnessCheck(
      `could not link successful deployment ${deployment.id} to the trusted workflow`,
    );
  }
  const runId = Number(match[1]);
  const jobId = Number(match[2]);
  return isPositive(runId) && isPositive(jobId)
    ? { runId, jobId }
    : failFreshnessCheck("invalid workflow run URL");
}
async function verifiedJob(deployment: Deployment, runId: number, jobId: number) {
  const job = await github<Job>(`${api}/actions/jobs/${jobId}`);
  return job.id === jobId &&
    job.run_id === runId &&
    isPositive(job.run_attempt) &&
    job.name === "Deploy" &&
    job.conclusion === "success" &&
    job.head_sha === deployment.sha
    ? job
    : failFreshnessCheck(`job ${jobId} does not match deployment ${deployment.id}`);
}
async function confirmRun(deployment: Deployment, runId: number, job: Job) {
  type Run = {
    id: number;
    run_attempt: number;
    head_sha: string;
    head_branch: string;
    path: string;
    conclusion: string;
  };
  const run = await github<Run>(`${api}/actions/runs/${runId}/attempts/${job.run_attempt}`);
  if (
    run.id !== runId ||
    run.run_attempt !== job.run_attempt ||
    run.head_sha !== deployment.sha ||
    run.path !== pagesWorkflow ||
    run.head_branch !== "main" ||
    run.conclusion !== "success"
  ) {
    return failFreshnessCheck(
      `unexpected workflow or result for run ${runId}, attempt ${job.run_attempt}`,
    );
  }
}
export async function activeRelease(): Promise<Release> {
  const deployments = await github<Deployment[]>(
    `${api}/deployments?environment=github-pages&per_page=20`,
  );
  for (const [index, deployment] of deployments.entries()) {
    if (!isPositive(deployment.id)) {
      return failFreshnessCheck("invalid deployment ID");
    }
    const [status] = await github<Status[]>(
      `${api}/deployments/${deployment.id}/statuses?per_page=1`,
    );
    if (status?.state !== "success") {
      continue;
    }

    const { runId, jobId } = deploymentIds(status, deployment);
    const job = await verifiedJob(deployment, runId, jobId);
    await confirmRun(deployment, runId, job);
    return {
      id: deployment.id,
      // Only accept cached evidence for the immediately preceding deployment.
      // An intervening failed deploy means we have no reliable shortcut.
      previousId: deployments[index + 1]?.id,
      run: runId,
      attempt: job.run_attempt,
      workflowSha: deployment.sha,
      utc: new Date(status.created_at).toISOString(),
    };
  }
  return failFreshnessCheck("no confirmed successful deployment on GitHub");
}

export function confirmBuildInfo(info: BuildInfo | null, release: Release): void {
  if (
    info?.run !== release.run ||
    info.attempt !== release.attempt ||
    info.workflowSha !== release.workflowSha ||
    !sha.test(info.sourceSha) ||
    !sha.test(info.notesSha) ||
    !isPositive(info.notesRun)
  ) {
    return failFreshnessCheck("build metadata does not match the GitHub deployment");
  }
}

export async function verifyPagesSettings(): Promise<void> {
  const settings = await github<{ cname: string; https_enforced: boolean; build_type: string }>(
    `${api}/pages`,
  );
  if (
    settings.cname !== "hse.nalinor.dev" ||
    !settings.https_enforced ||
    settings.build_type !== "workflow"
  ) {
    throw new Error(
      "Pages settings — expected hse.nalinor.dev, enforced HTTPS and an Actions build",
    );
  }
}
