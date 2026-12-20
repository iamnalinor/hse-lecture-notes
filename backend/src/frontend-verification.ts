import type { Env, FetchLike } from "./types";

import { logEvent } from "./logger";

// The public frontend verification (`.github/workflows/verify-frontend-deploy.yml`) runs every
// five minutes: GitHub's own `schedule` fires hours late, so the Worker cron dispatches it.
const WORKFLOW =
  "https://api.github.com/repos/iamnalinor/hse-lecture-notes/actions/workflows/verify-frontend-deploy.yml";
/** Statuses of a run that has not started yet, including one waiting for the concurrency group. */
const WAITING = new Set(["pending", "queued", "requested", "waiting"]);

type Runs = { workflow_runs: { status: string }[] };

function githubHeaders(token: string): Headers {
  const headers = new Headers({
    Accept: "application/vnd.github+json",
    "User-Agent": "hse-lecture-notes-api",
    "X-GitHub-Api-Version": "2022-11-28",
  });
  headers.set("Authorization", `Bearer ${token}`);
  return headers;
}

async function listRuns(query: string, token: string, fetcher: FetchLike): Promise<Runs> {
  const response = await fetcher(`${WORKFLOW}/runs?branch=main&${query}`, {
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
): Promise<"already queued" | "dispatched"> {
  const token = rawToken?.trim();
  if (!token) {
    throw new Error("Missing FRONTEND_VERIFY_GITHUB_TOKEN");
  }
  // Runs share the `pages` queue with deploys; one run that has not started is enough.
  const recent = await listRuns("per_page=10", token, fetcher);
  if (recent.workflow_runs.some(({ status }) => WAITING.has(status))) {
    return "already queued";
  }
  const response = await fetcher(`${WORKFLOW}/dispatches`, {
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

export async function scheduleVerification(
  env: Pick<Env, "FRONTEND_VERIFY_GITHUB_TOKEN">,
  fetcher: FetchLike,
): Promise<void> {
  try {
    await dispatchFrontendVerification(env.FRONTEND_VERIFY_GITHUB_TOKEN, fetcher);
  } catch (error) {
    const message =
      error instanceof Error &&
      /^(?:GitHub (?:runs|dispatch): HTTP \d{3}|Missing FRONTEND_VERIFY_GITHUB_TOKEN)$/u.test(
        error.message,
      )
        ? error.message
        : "Dispatch unavailable";
    logEvent("error", "frontend_verify_dispatch", { message });
  }
}
