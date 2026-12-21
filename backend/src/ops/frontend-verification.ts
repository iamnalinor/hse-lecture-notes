import type { Env, FetchLike } from "../types";

import { TrackedD1 } from "../db";
import { logEvent } from "../logger";
import { sendOwnerAlert } from "./telegram-alerts";

// The public frontend verification (`.github/workflows/verify-frontend-deploy.yml`) runs every
// five minutes: GitHub's own `schedule` fires hours late, so the Worker cron dispatches it.
const WORKFLOWS = "https://api.github.com/repos/iamnalinor/hse-lecture-notes/actions/workflows";
const VERIFY = "verify-frontend-deploy.yml";
/** Statuses of a run that has not started yet, including one waiting for the concurrency group. */
const WAITING = new Set(["pending", "queued", "requested", "waiting"]);

type Run = { status: string; conclusion: null | string; updated_at: string; id: number };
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

async function listRuns(workflow: string, token: string, fetcher: FetchLike): Promise<Runs> {
  const response = await fetcher(`${WORKFLOWS}/${workflow}/runs?branch=main&per_page=10`, {
    headers: githubHeaders(token),
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) {
    throw new Error(`GitHub runs: HTTP ${String(response.status)}`);
  }
  return await response.json<Runs>();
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
  const recent = recentRuns ?? (await listRuns(VERIFY, token, fetcher));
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

function incidentHistory(history: Runs) {
  let latest: Run | undefined;
  let recoveryMs = 0;
  for (const run of history.workflow_runs) {
    if (run.status !== "completed") {
      continue;
    }
    if (run.conclusion === "success") {
      recoveryMs = Math.max(recoveryMs, Date.parse(run.updated_at));
    } else if (
      (run.conclusion === "failure" || run.conclusion === "timed_out") &&
      (latest === undefined || run.updated_at > latest.updated_at)
    ) {
      latest = run;
    }
  }
  return { latest, recoveryMs };
}

async function reportFailure(
  env: AlertEnv,
  fetcher: FetchLike,
  { workflow, history }: { workflow: string; history: Runs },
) {
  const { latest, recoveryMs } = incidentHistory(history);
  if (latest === undefined || Date.parse(latest.updated_at) <= recoveryMs) {
    return;
  }
  const isVerification = workflow === VERIFY;
  const title = isVerification
    ? "Не прошла проверка сайта"
    : "Не удалось обновить скрипты аналитики и входа";
  const reason =
    latest.conclusion === "timed_out" ? "Истекло время выполнения" : "Ошибка выполнения";
  await sendOwnerAlert(
    env,
    new TrackedD1(env.DB),
    {
      key: isVerification ? "lastFrontendFailureAt" : "lastVendorFailureAt",
      lastSuccessMs: recoveryMs,
    },
    `${title}. ${reason}.
https://github.com/iamnalinor/hse-lecture-notes/actions/runs/${latest.id}`,
    Date.now(),
    fetcher,
  );
}

async function monitor(
  env: AlertEnv,
  fetcher: FetchLike,
  { workflow, recent }: { workflow: string; recent?: Runs },
) {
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
    await reportFailure(env, fetcher, {
      workflow,
      history: recent ?? (await listRuns(workflow, token, fetcher)),
    });
  } catch {
    logEvent("error", "workflow_monitor", {
      workflow,
      message: "Failed to check or report workflow status",
    });
  }
}

export async function scheduleVerification(env: AlertEnv, fetcher: FetchLike): Promise<void> {
  const token = env.FRONTEND_VERIFY_GITHUB_TOKEN?.trim();
  let recent: Runs | undefined;
  try {
    if (token !== undefined && token !== "") {
      recent = await listRuns(VERIFY, token, fetcher);
    }
    await dispatchFrontendVerification(token, fetcher, recent);
  } catch (error) {
    const message =
      error instanceof Error &&
      /^(?:GitHub (?:runs|dispatch): HTTP \d{3}|Missing FRONTEND_VERIFY_GITHUB_TOKEN)$/u.test(
        error.message,
      )
        ? error.message
        : "Dispatch unavailable";
    logEvent("error", "frontend_verify_dispatch", { message });
    try {
      await sendOwnerAlert(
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
  await Promise.all([
    recent === undefined ? undefined : monitor(env, fetcher, { workflow: VERIFY, recent }),
    monitor(env, fetcher, { workflow: "sync-vendor.yml" }),
  ]);
}
