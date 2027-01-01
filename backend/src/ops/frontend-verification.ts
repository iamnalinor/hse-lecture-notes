import type { Env, FetchLike } from "../types";

import { TrackedD1 } from "../db";
import { logEvent } from "../logger";
import { githubGet, githubHeaders } from "./github-api";
import { type AlertKey, didSendOwnerAlert } from "./telegram-alerts";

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
  run_attempt: number;
};
type Runs = { workflow_runs: Run[] };
type AlertEnv = Pick<
  Env,
  "DB" | "FRONTEND_VERIFY_GITHUB_TOKEN" | "OWNER_TELEGRAM_ID" | "TELEGRAM_BOT_TOKEN"
>;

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

type Reason = "mismatch" | "unknown" | "unverified";

type Artifacts = { artifacts: { name: string }[]; total_count: number };

function reportReason(run: Run, reports: Artifacts): Reason {
  // Artifacts from older attempts of a rerun can share the same run ID.
  const prefix = `frontend-verification-${run.id}-${run.run_attempt}-`;
  const current = reports.artifacts.filter(({ name }) => name.startsWith(prefix));
  if (current.some(({ name }) => name === `${prefix}mismatch`)) {
    return "mismatch";
  }
  if (current.length !== 1 || reports.total_count > reports.artifacts.length) {
    return "unknown";
  }
  return current[0]?.name === `${prefix}unverified` ? "unverified" : "unknown";
}

type Finding = { reason: Reason; isLookupFailed?: true };

const isInterrupted = ({ conclusion }: Run) =>
  conclusion === "cancelled" || conclusion === "timed_out";

async function failureReason(run: Run, { token, fetcher }: GitHub): Promise<Finding> {
  if (!isInterrupted(run) && run.conclusion !== "failure") {
    return { reason: "unknown" };
  }
  // Cancellation can happen after the verifier has already published a mismatch.
  const fallback = isInterrupted(run) ? "unverified" : "unknown";
  if (!Number.isSafeInteger(run.run_attempt) || run.run_attempt < 1) {
    return { reason: fallback };
  }
  try {
    const reports = await githubGet<Artifacts>(
      `${ACTIONS}/runs/${run.id}/artifacts?per_page=100`,
      token,
      fetcher,
    );
    const reason = reportReason(run, reports);
    return { reason: reason === "unknown" ? fallback : reason };
  } catch {
    return { reason: fallback, isLookupFailed: true };
  }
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

/** The most certain reason among the failures since the last success, newest first. */
async function selectIncident(
  failures: Run[],
  github: GitHub,
): Promise<undefined | { run: Run; reason: Reason }> {
  // Polling the same run twice never counts as two failures. A later run must
  // not hide a mismatch that finished between polls or whose delivery failed.
  const examined: { run: Run; reason: Reason }[] = [];
  let canRead = true;
  for (const run of failures) {
    // GitHub is limiting or failing reads: the next poll looks at the older reports.
    // The conclusion of an interrupted run is already known without one.
    if (!canRead && !isInterrupted(run)) {
      break;
    }
    const { reason, isLookupFailed }: Finding = canRead
      ? await failureReason(run, github)
      : { reason: "unverified" };
    if (reason === "mismatch") {
      return { run, reason };
    }
    examined.push({ run, reason });
    canRead &&= isLookupFailed !== true;
  }
  const unknown = examined.find(({ reason }) => reason === "unknown");
  return unknown ?? (examined.length < 2 ? undefined : examined[0]);
}

async function incidentHistory(history: Runs, github: GitHub) {
  const completed = history.workflow_runs.filter(({ status }) => status === "completed");
  const recent = completed.filter(({ conclusion }) => conclusion === "success");
  const recoveryMs = await lastSuccess(
    history,
    github,
    Math.max(0, ...recent.map((run) => Date.parse(run.updated_at))),
  );
  const failures = completed
    .filter(
      (run) =>
        run.conclusion !== "skipped" &&
        run.conclusion !== "neutral" &&
        Date.parse(run.updated_at) > recoveryMs,
    )
    .toSorted((a, b) => Date.parse(b.updated_at) - Date.parse(a.updated_at));

  const incident = await selectIncident(failures, github);
  return incident === undefined ? undefined : { ...incident, recoveryMs };
}

const alertKeys: Record<Reason, AlertKey> = {
  mismatch: "lastFrontendMismatchAt",
  unknown: "lastFrontendUnknownAt",
  unverified: "lastFrontendUnverifiedAt",
};

const messages = {
  mismatch: "Проверка сайта выявила расхождение.",
  unknown: "Не прошла проверка сайта. Причину установить не удалось.",
  unverified: "Не удалось проверить сайт два раза подряд.",
};

async function reportFailure(env: AlertEnv, github: GitHub, history: Runs) {
  const incident = await incidentHistory(history, github);
  if (incident === undefined) {
    return;
  }
  const { run, recoveryMs, reason } = incident;
  await didSendOwnerAlert(
    env,
    new TrackedD1(env.DB),
    {
      key: alertKeys[reason],
      lastSuccessMs: recoveryMs,
      failureMs: Date.parse(run.updated_at),
    },
    `${messages[reason]}
https://github.com/iamnalinor/hse-lecture-notes/actions/runs/${run.id}`,
    Date.now(),
    github.fetcher,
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

const DISPATCH_UNAVAILABLE = "Dispatch unavailable";

/** The cron ticks every five minutes, so a run this recent means the previous dispatch worked. */
const PREVIOUS_DISPATCH_MS = 9 * 60_000;

/** One transient failure costs a single check. Only the next one in a row is worth an alert. */
const isFirstTransientFailure = (message: string, recent: Runs | undefined) =>
  (message === DISPATCH_UNAVAILABLE || /HTTP (?:408|429|5\d{2})$/u.test(message)) &&
  recent?.workflow_runs.some(
    ({ created_at }) => Date.now() - Date.parse(created_at) < PREVIOUS_DISPATCH_MS,
  ) === true;

async function reportDispatchError(env: AlertEnv, fetcher: FetchLike, message: string) {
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

export async function scheduleVerification(env: AlertEnv, fetcher: FetchLike): Promise<void> {
  const token = env.FRONTEND_VERIFY_GITHUB_TOKEN?.trim();
  let recent: Runs | undefined;
  try {
    if (token !== undefined && token !== "") {
      recent = await listRuns(token, fetcher);
    }
    await dispatchFrontendVerification(token, fetcher, recent);
  } catch (error) {
    const message = safeGitHubError(error, DISPATCH_UNAVAILABLE);
    logEvent("error", "frontend_verify_dispatch", { message });
    if (!isFirstTransientFailure(message, recent)) {
      await reportDispatchError(env, fetcher, message);
    }
  }
  if (recent !== undefined) {
    await monitor(env, fetcher, recent);
  }
}
