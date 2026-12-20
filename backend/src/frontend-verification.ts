import type { Env, FetchLike } from "./types";

import { jsonResponse } from "./cors";
import { logEvent } from "./logger";

// The public frontend verification (`.github/workflows/verify-frontend-deploy.yml`) runs every
// five minutes: GitHub's own `schedule` fires hours late, so the Worker cron dispatches it.
// The badge reads the latest completed run; anyone can check the same data in the Actions API.
const WORKFLOW =
  "https://api.github.com/repos/iamnalinor/hse-lecture-notes/actions/workflows/verify-frontend-deploy.yml";
/** Longer than a Pages deploy holds the shared `pages` queue (build up to 25 minutes). */
const STALE_MINUTES = 45;
/** Statuses of a run that has not started yet, including one waiting for the concurrency group. */
const WAITING = new Set(["pending", "queued", "requested", "waiting"]);

type Runs = {
  total_count: number;
  workflow_runs: {
    id: number;
    run_attempt: number;
    conclusion: null | string;
    status: string;
    updated_at: string;
  }[];
};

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
  });
  if (!response.ok) {
    throw new Error(`GitHub runs: HTTP ${String(response.status)}`);
  }
  return await response.json<Runs>();
}

export async function dispatchFrontendVerification(
  token: string | undefined,
  fetcher: FetchLike,
): Promise<"already queued" | "dispatched"> {
  if (token === undefined || token.trim() === "") {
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
    body: JSON.stringify({ ref: "main", inputs: { worker: true } }),
  });
  if (!response.ok) {
    throw new Error(`GitHub dispatch: HTTP ${String(response.status)}`);
  }
  return "dispatched";
}

// Store only the last dispatch error. A read-only token can list successful
// manual runs while the POST returns 403. The badge must surface that too.
export async function scheduleVerification(
  env: Pick<Env, "DB" | "FRONTEND_VERIFY_GITHUB_TOKEN">,
  fetcher: FetchLike,
): Promise<void> {
  try {
    const result = await dispatchFrontendVerification(env.FRONTEND_VERIFY_GITHUB_TOKEN, fetcher);
    if (result === "dispatched") {
      await env.DB.prepare("DELETE FROM frontend_dispatch_error WHERE id = 1").run();
    }
  } catch (error) {
    const message =
      error instanceof Error &&
      /^(?:GitHub (?:runs|dispatch): HTTP \d{3}|Missing FRONTEND_VERIFY_GITHUB_TOKEN)$/u.test(
        error.message,
      )
        ? error.message
        : "Dispatch unavailable";
    const saved = await env.DB.prepare(
      "INSERT INTO frontend_dispatch_error (id, message) VALUES (1, ?) ON CONFLICT(id) DO UPDATE SET message = excluded.message WHERE message <> excluded.message",
    )
      .bind(message)
      .run();
    if (saved.meta.changes > 0) {
      logEvent("error", "frontend_verify_dispatch", { message });
    }
  }
}

const badge = (message: string, color: string) =>
  ({ schemaVersion: 1, label: "сайт", message, color }) as const;

async function isConfirmedMismatch(
  run: Runs["workflow_runs"][number],
  token: string,
  fetcher: FetchLike,
) {
  const url = `https://api.github.com/repos/iamnalinor/hse-lecture-notes/actions/runs/${String(run.id)}/artifacts`;
  const response = await fetcher(url, { headers: githubHeaders(token) });
  if (!response.ok) {
    return false;
  }
  const { artifacts } = await response.json<{ artifacts: { name: string }[] }>();
  const expected = `frontend-verification-${String(run.id)}-${String(run.run_attempt)}-mismatch`;
  return artifacts.some(({ name }) => name === expected);
}

async function lastSuccess(token: string, fetcher: FetchLike) {
  try {
    const runs = await listRuns("status=success&per_page=1", token, fetcher);
    const last = runs.workflow_runs[0];
    return last?.conclusion === "success" && Number.isFinite(Date.parse(last.updated_at))
      ? ` · успех ${last.updated_at.replace("T", " ").slice(0, 16)} UTC`
      : "";
  } catch {
    return "";
  }
}

/** shields.io endpoint badge (https://shields.io/badges/endpoint-badge). */
export async function frontendVerificationBadge(
  token: string | undefined,
  fetcher: FetchLike,
  now = Date.now(),
): Promise<ReturnType<typeof badge>> {
  if (token === undefined || token.trim() === "") {
    return badge("нет токена запуска", "orange");
  }
  const runs = await listRuns("status=completed&per_page=1", token, fetcher);
  const [run] = runs.workflow_runs;
  if (run === undefined || Number.isNaN(Date.parse(run.updated_at))) {
    return badge("нет данных", "lightgrey");
  }
  const minutes = Math.max(0, Math.round((now - Date.parse(run.updated_at)) / 60_000));
  const age = `${String(minutes)} мин назад`;
  if (minutes > STALE_MINUTES) {
    return badge(
      `нет проверок ${String(minutes)} мин${await lastSuccess(token, fetcher)}`,
      "orange",
    );
  }
  if (run.conclusion === "success") {
    return badge(`совпадает с аттестацией · ${age}`, "brightgreen");
  }
  const last = await lastSuccess(token, fetcher);
  return run.conclusion === "failure" && (await isConfirmedMismatch(run, token, fetcher))
    ? badge(`расхождение · ${age}${last}`, "red")
    : badge(`не удалось проверить · ${age}${last}`, "orange");
}

type BadgeContext = {
  env: Pick<Env, "DB" | "FRONTEND_VERIFY_GITHUB_TOKEN">;
  cache: Pick<Cache, "match" | "put">;
  fetcher: FetchLike;
};

async function cacheBadge({ env, cache, fetcher }: BadgeContext, key: Request) {
  let data: ReturnType<typeof badge>;
  try {
    const error = await env.DB.prepare(
      "SELECT message FROM frontend_dispatch_error WHERE id = 1",
    ).first<string>("message");
    data = await frontendVerificationBadge(env.FRONTEND_VERIFY_GITHUB_TOKEN, fetcher);
    if (error !== null && data.color === "brightgreen") {
      data = badge("ошибка запуска проверки", "orange");
    }
  } catch (error) {
    logEvent("error", "frontend_verify_badge", {
      message:
        error instanceof Error && /^GitHub runs: HTTP \d{3}$/u.test(error.message)
          ? error.message
          : "Status unavailable",
    });
    data = badge("не удалось проверить статус", "orange");
  }
  await cache.put(key, Response.json(data, { headers: { "Cache-Control": "public, max-age=60" } }));
  return data;
}

export async function badgeResponse(
  url: URL,
  origin: null | string,
  context: BadgeContext,
): Promise<Response> {
  // Ignore query strings and never store a request's Origin in the shared cache.
  const key = new Request(`${url.origin}${url.pathname}`);
  const cached = await context.cache.match(key);
  const data =
    cached === undefined
      ? await cacheBadge(context, key)
      : await cached.json<ReturnType<typeof badge>>();
  const response = jsonResponse(200, data, { allowedOrigin: origin });
  response.headers.set("Vary", "Origin");
  return response;
}
