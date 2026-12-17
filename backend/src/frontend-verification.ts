import type { FetchLike } from "./types";

// The public frontend verification (`.github/workflows/verify-frontend-deploy.yml`) runs every
// five minutes: GitHub's own `schedule` fires hours late, so the Worker cron dispatches it.
// The badge reads the latest completed run; anyone can check the same data in the Actions API.
const WORKFLOW =
  "https://api.github.com/repos/iamnalinor/hse-lecture-notes/actions/workflows/verify-frontend-deploy.yml";
/** Three missed five-minute runs plus run time: the checks have stopped. */
const STALE_MINUTES = 20;

type Runs = {
  total_count: number;
  workflow_runs: { conclusion: null | string; updated_at: string }[];
};

function githubHeaders(token: string | undefined): Headers {
  const headers = new Headers({
    Accept: "application/vnd.github+json",
    "User-Agent": "hse-lecture-notes-api",
    "X-GitHub-Api-Version": "2022-11-28",
  });
  if (token) {
    headers.set("Authorization", `Bearer ${token}`);
  }
  return headers;
}

async function listRuns(
  query: string,
  token: string | undefined,
  fetcher: FetchLike,
): Promise<Runs> {
  const response = await fetcher(`${WORKFLOW}/runs?branch=main&per_page=1&${query}`, {
    headers: githubHeaders(token),
  });
  if (!response.ok) {
    throw new Error(`GitHub runs: HTTP ${String(response.status)}`);
  }
  return (await response.json()) as Runs;
}

export async function dispatchFrontendVerification(
  token: string | undefined,
  fetcher: FetchLike,
): Promise<"already queued" | "dispatched" | "no token"> {
  if (!token) {
    return "no token";
  }
  // Runs share the `pages` queue with deploys; one waiting run is enough.
  if ((await listRuns("status=queued", token, fetcher)).total_count > 0) {
    return "already queued";
  }
  const response = await fetcher(`${WORKFLOW}/dispatches`, {
    method: "POST",
    headers: githubHeaders(token),
    body: JSON.stringify({ ref: "main" }),
  });
  if (!response.ok) {
    throw new Error(`GitHub dispatch: HTTP ${String(response.status)}`);
  }
  return "dispatched";
}

/** shields.io endpoint badge (https://shields.io/badges/endpoint-badge). */
export async function frontendVerificationBadge(
  token: string | undefined,
  fetcher: FetchLike,
  now = Date.now(),
): Promise<{ schemaVersion: 1; label: string; message: string; color: string }> {
  const badge = (message: string, color: string) =>
    ({ schemaVersion: 1, label: "сайт", message, color }) as const;
  const [run] = (await listRuns("status=completed", token, fetcher)).workflow_runs;
  const updated = run === undefined ? NaN : Date.parse(run.updated_at);
  if (run === undefined || Number.isNaN(updated)) {
    return badge("нет данных", "lightgrey");
  }
  const minutes = Math.max(0, Math.round((now - updated) / 60_000));
  if (minutes > STALE_MINUTES) {
    return badge(`нет проверок ${String(minutes)} мин`, "orange");
  }
  const age = `${String(minutes)} мин назад`;
  if (run.conclusion === "success") {
    return badge(`совпадает с аттестацией · ${age}`, "brightgreen");
  }
  if (run.conclusion === "failure" || run.conclusion === "timed_out") {
    return badge(`расхождение · ${age}`, "red");
  }
  return badge(`проверка прервана · ${age}`, "lightgrey");
}
