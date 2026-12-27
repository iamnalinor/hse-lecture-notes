import type { Env, FetchLike } from "../types";

import { TrackedD1 } from "../db";
import { logEvent } from "../logger";
import { didSendOwnerAlert } from "./telegram-alerts";

// The public frontend verification (`.github/workflows/verify-frontend-deploy.yml`) runs every
// five minutes: GitHub's own `schedule` fires hours late, so the Worker cron dispatches it.
const ACTIONS = "https://api.github.com/repos/iamnalinor/hse-lecture-notes/actions";
const WORKFLOWS = `${ACTIONS}/workflows`;
const WINDOW = 10;
const VERIFY = "verify-frontend-deploy.yml";
/** Statuses of a run that has not started yet, including one waiting for the concurrency group. */
const WAITING = new Set(["pending", "queued", "requested", "waiting"]);

/** Deploys share the queue and take under an hour: a run waiting longer is stuck, and nothing is checked meanwhile. */
const STUCK_AFTER_MS = 2 * 60 * 60_000;

type Run = {
  status: string;
  conclusion: null | string;
  created_at: string;
  updated_at: string;
  id: number;
};
type Runs = { workflow_runs: Run[] };
type AlertEnv = Pick<
  Env,
  "DB" | "FRONTEND_VERIFY_GITHUB_TOKEN" | "OWNER_TELEGRAM_ID" | "TELEGRAM_BOT_TOKEN"
>;

function githubHeaders(token: string): Headers {
  const headers = new Headers({
    Accept: "application/vnd.github+json",
    "User-Agent": "hse-lecture-notes-api",
    "X-GitHub-Api-Version": "2022-11-28",
  });
  headers.set("Authorization", `Bearer ${token}`);
  return headers;
}

async function githubGet<T>(url: string, token: string, fetcher: FetchLike): Promise<T> {
  const response = await fetcher(url, {
    headers: githubHeaders(token),
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) {
    throw new Error(`GitHub runs: HTTP ${String(response.status)}`);
  }
  return await response.json<T>();
}

async function listRuns(token: string, fetcher: FetchLike) {
  return await githubGet<Runs>(
    `${WORKFLOWS}/${VERIFY}/runs?branch=main&per_page=${WINDOW}`,
    token,
    fetcher,
  );
}

export async function dispatchFrontendVerification(
  rawToken: string | undefined,
  fetcher: FetchLike,
  recentRuns?: Runs,
): Promise<"already queued" | "dispatched"> {
  const token = rawToken?.trim();
  if (token === undefined || token === "") {
    throw new Error("Missing FRONTEND_VERIFY_GITHUB_TOKEN");
  }
  // Runs share the `pages` queue with deploys; one run that has not started is enough.
  const recent = recentRuns ?? (await listRuns(token, fetcher));
  if (recent.workflow_runs.some(({ status }) => WAITING.has(status))) {
    return "already queued";
  }
  const response = await fetcher(`${WORKFLOWS}/${VERIFY}/dispatches`, {
    method: "POST",
    headers: githubHeaders(token),
    signal: AbortSignal.timeout(15_000),
    body: JSON.stringify({ ref: "main", inputs: { worker: true } }),
  });
  if (!response.ok) {
    throw new Error(`GitHub dispatch: HTTP ${String(response.status)}`);
  }
  return "dispatched";
}

type GitHub = { token: string; fetcher: FetchLike };

// GitHub can report job-level timeouts as cancellations. Queue time is not execution time.
async function hasHitJobLimit(run: Run, { token, fetcher }: GitHub) {
  type Job = { conclusion: string; started_at: string; completed_at: string };
  const limitMs = 15 * 60_000;
  const { jobs } = await githubGet<{ jobs: Job[] }>(
    `${ACTIONS}/runs/${run.id}/jobs`,
    token,
    fetcher,
  );
  return jobs.some(
    (job) =>
      job.conclusion === "cancelled" &&
      Date.parse(job.completed_at) - Date.parse(job.started_at) >= limitMs,
  );
}

const failures = new Set(["failure", "startup_failure", "timed_out"]);
function recentOutcomes(history: Runs) {
  let latest: Run | undefined;
  let recoveryMs = 0;
  for (const run of history.workflow_runs) {
    if (run.status !== "completed") {
      continue;
    }
    if (run.conclusion === "success") {
      recoveryMs = Math.max(recoveryMs, Date.parse(run.updated_at));
    } else if (
      failures.has(run.conclusion ?? "") &&
      (latest === undefined || run.updated_at > latest.updated_at)
    ) {
      latest = run;
    }
  }
  return { latest, recoveryMs };
}

async function lastSuccess(history: Runs, github: GitHub, recentMs: number) {
  if (recentMs > 0 || history.workflow_runs.length < WINDOW) {
    return recentMs;
  }
  const url = `${WORKFLOWS}/${VERIFY}/runs?branch=main&status=success&per_page=1`;
  const previous = await githubGet<Runs>(url, github.token, github.fetcher);
  const success = previous.workflow_runs[0];
  return success === undefined ? 0 : Date.parse(success.updated_at);
}

async function incidentHistory(history: Runs, github: GitHub) {
  const recent = recentOutcomes(history);
  const recoveryMs = await lastSuccess(history, github, recent.recoveryMs);
  // An ordinary failure is enough evidence even if the jobs API is unavailable.
  if (recent.latest !== undefined && Date.parse(recent.latest.updated_at) > recoveryMs) {
    return { latest: recent.latest, recoveryMs };
  }
  for (const run of history.workflow_runs) {
    if (
      run.status === "completed" &&
      run.conclusion === "cancelled" &&
      Date.parse(run.updated_at) > recoveryMs &&
      (await hasHitJobLimit(run, github))
    ) {
      return { latest: { ...run, conclusion: "timed_out" }, recoveryMs };
    }
  }
  return { latest: undefined, recoveryMs };
}

async function reportFailure(env: AlertEnv, github: GitHub, history: Runs) {
  const { fetcher } = github;
  const { latest, recoveryMs } = await incidentHistory(history, github);
  if (latest === undefined) {
    return;
  }
  const reason =
    latest.conclusion === "timed_out" ? "Истекло время выполнения" : "Ошибка выполнения";
  await didSendOwnerAlert(
    env,
    new TrackedD1(env.DB),
    {
      key: "lastFrontendFailureAt",
      lastSuccessMs: recoveryMs,
      failureMs: Date.parse(latest.updated_at),
    },
    `Не прошла проверка сайта. ${reason}.
https://github.com/iamnalinor/hse-lecture-notes/actions/runs/${latest.id}`,
    Date.now(),
    fetcher,
  );
}

/** A run stuck in the queue stops every later check, and `reportFailure` sees only finished runs. */
async function reportStuckQueue(env: AlertEnv, fetcher: FetchLike, history: Runs) {
  const now = Date.now();
  const stuck = history.workflow_runs.find(
    ({ created_at, status }) =>
      WAITING.has(status) && now - Date.parse(created_at) >= STUCK_AFTER_MS,
  );
  if (stuck === undefined) {
    return;
  }
  await didSendOwnerAlert(
    env,
    new TrackedD1(env.DB),
    "lastFrontendStuckAt",
    `Проверка сайта больше двух часов ждет очереди, новые не запускаются.
https://github.com/iamnalinor/hse-lecture-notes/actions/runs/${stuck.id}`,
    now,
    fetcher,
  );
}

function safeGitHubError(error: unknown, fallback: string) {
  return error instanceof Error &&
    /^(?:GitHub (?:runs|dispatch): HTTP \d{3}|Missing FRONTEND_VERIFY_GITHUB_TOKEN)$/u.test(
      error.message,
    )
    ? error.message
    : fallback;
}

async function monitor(env: AlertEnv, fetcher: FetchLike, recent: Runs) {
  const token = env.FRONTEND_VERIFY_GITHUB_TOKEN?.trim();
  if (
    token === undefined ||
    token === "" ||
    env.TELEGRAM_BOT_TOKEN === undefined ||
    env.OWNER_TELEGRAM_ID === undefined
  ) {
    return;
  }
  try {
    await reportStuckQueue(env, fetcher, recent);
    await reportFailure(env, { token, fetcher }, recent);
  } catch (error) {
    logEvent("error", "workflow_monitor", {
      workflow: VERIFY,
      message: safeGitHubError(error, "Failed to check or report workflow status"),
    });
  }
}

export async function scheduleVerification(env: AlertEnv, fetcher: FetchLike): Promise<void> {
  const token = env.FRONTEND_VERIFY_GITHUB_TOKEN?.trim();
  let recent: Runs | undefined;
  try {
    if (token !== undefined && token !== "") {
      recent = await listRuns(token, fetcher);
    }
    await dispatchFrontendVerification(token, fetcher, recent);
  } catch (error) {
    const message = safeGitHubError(error, "Dispatch unavailable");
    logEvent("error", "frontend_verify_dispatch", { message });
    try {
      await didSendOwnerAlert(
        env,
        new TrackedD1(env.DB),
        "lastFrontendDispatchErrorAt",
        `Не удалось запустить проверку сайта. ${message}. Следующая попытка через 5 минут.\nhttps://github.com/iamnalinor/hse-lecture-notes/actions/workflows/verify-frontend-deploy.yml`,
        Date.now(),
        fetcher,
      );
    } catch {
      logEvent("error", "frontend_verify_alert", { message: "Alert storage unavailable" });
    }
  }
  if (recent !== undefined) {
    await monitor(env, fetcher, recent);
  }
}
