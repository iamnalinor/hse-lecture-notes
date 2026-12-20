import { github, hln, pagesWorkflow, sha, type BetterJudge } from "./provenance.ts";

export const origin = "https://hse.nalinor.dev";
const api = `/repos/${hln}`;

export function confirmCname(aliases: string[]) {
  const expected = "iamnalinor.github.io";
  if (aliases.length !== 1 || aliases[0]?.toLowerCase().replace(/\.$/u, "") !== expected) {
    throw new Error(
      `Проверка CNAME hse.nalinor.dev — DNS не вернул единственный алиас ${expected}`,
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
type Deployment = { id: number; sha: string; ref: string; task: string };
type Status = { state: string; log_url: string; environment_url: string; created_at: string };
type Job = {
  id: number;
  run_id: number;
  run_attempt: number;
  head_sha: string;
  name: string;
  conclusion: string;
};
type Run = {
  id: number;
  run_attempt: number;
  head_sha: string;
  head_branch: string;
  path: string;
  conclusion: string;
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

const positive = (id: number) => Number.isSafeInteger(id) && id > 0;
const unavailable = (reason: string): never => {
  throw new Error(`Проверка GitHub Pages — актуальность не подтверждена: ${reason}`);
};

export async function activeRelease(): Promise<Release> {
  const deployments = await github<Deployment[]>(
    `${api}/deployments?environment=github-pages&per_page=20`,
  );
  for (const [index, deployment] of deployments.entries()) {
    if (!positive(deployment.id)) return unavailable("некорректный ID деплоя");
    const [status] = await github<Status[]>(
      `${api}/deployments/${deployment.id}/statuses?per_page=1`,
    );
    if (status?.state !== "success") continue;

    const logPrefix = `https://github.com/${hln}/actions/runs/`;
    const match = status.log_url?.startsWith(logPrefix)
      ? /^(\d+)\/job\/(\d+)$/u.exec(status.log_url.slice(logPrefix.length))
      : null;
    if (
      !match ||
      status.environment_url !== origin + "/" ||
      deployment.ref !== "main" ||
      deployment.task !== "deploy" ||
      !sha.test(deployment.sha) ||
      !Number.isFinite(Date.parse(status.created_at))
    ) {
      return unavailable(
        `не удалось связать успешный деплой ${deployment.id} с доверенным workflow`,
      );
    }
    const runId = Number(match[1]);
    const jobId = Number(match[2]);
    if (!positive(runId) || !positive(jobId)) return unavailable("некорректная ссылка на запуск");
    const job = await github<Job>(`${api}/actions/jobs/${jobId}`);
    if (
      job.id !== jobId ||
      job.run_id !== runId ||
      !positive(job.run_attempt) ||
      job.name !== "Deploy" ||
      job.conclusion !== "success" ||
      job.head_sha !== deployment.sha
    ) {
      return unavailable(`параметры job ${jobId} не совпадают с деплоем ${deployment.id}`);
    }
    const run = await github<Run>(`${api}/actions/runs/${runId}/attempts/${job.run_attempt}`);
    if (
      run.id !== runId ||
      run.run_attempt !== job.run_attempt ||
      run.head_sha !== deployment.sha ||
      run.path !== pagesWorkflow ||
      run.head_branch !== "main" ||
      run.conclusion !== "success"
    ) {
      return unavailable(
        `workflow или результат запуска ${runId}, попытка ${job.run_attempt}, не совпал`,
      );
    }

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
  return unavailable("в GitHub отсутствует подтверждённый успешный деплой");
}

export function confirmBuildInfo(info: BuildInfo, release: Release) {
  if (
    info?.run !== release.run ||
    info.attempt !== release.attempt ||
    info.workflowSha !== release.workflowSha ||
    !sha.test(info.sourceSha) ||
    !sha.test(info.notesSha) ||
    !positive(info.notesRun)
  ) {
    return unavailable("метаданные сборки не совпадают с деплоем GitHub");
  }
}

export async function verifyPagesSettings() {
  const settings = await github<{ cname: string; https_enforced: boolean; build_type: string }>(
    `${api}/pages`,
  );
  if (
    settings.cname !== "hse.nalinor.dev" ||
    settings.https_enforced !== true ||
    settings.build_type !== "workflow"
  ) {
    throw new Error(
      "Проверка настроек Pages — ожидались hse.nalinor.dev, обязательный HTTPS и сборка Actions",
    );
  }
}
