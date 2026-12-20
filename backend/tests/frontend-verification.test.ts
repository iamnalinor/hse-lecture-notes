import { Database } from "bun:sqlite";
import { expect, mock, spyOn, test } from "bun:test";

import {
  badgeResponse,
  dispatchFrontendVerification,
  frontendVerificationBadge,
  scheduleVerification,
} from "../src/frontend-verification";

function fakeGitHub(responses: Record<string, unknown>) {
  type Call = { url: string; method: string; auth: null | string; body: null | string };
  const calls: Call[] = [];
  const fetcher = async (input: Request | string | URL, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input);
    const headers = new Headers(init?.headers);
    calls.push({
      url,
      method: init?.method ?? "GET",
      auth: headers.get("Authorization"),
      body: typeof init?.body === "string" ? init.body : null,
    });
    const key = Object.keys(responses).find((prefix) => url.includes(prefix));
    await Promise.resolve();
    return key === undefined ? new Response(null, { status: 204 }) : Response.json(responses[key]);
  };
  return { calls, fetcher };
}

const failureMessage = async (call: Promise<string>) => {
  try {
    await call;
    return "";
  } catch (error) {
    return String(error);
  }
};

const runs = (list: { conclusion: string; updated_at: string; status?: string }[]) => ({
  total_count: list.length,
  workflow_runs: list.map((run) => ({ status: "completed", ...run })),
});

test("dispatches the verification on main with the token, unless one has not started yet", async () => {
  const done = runs([{ conclusion: "success", updated_at: "", status: "completed" }]);
  const idle = fakeGitHub({ "per_page=10": done });
  expect(await dispatchFrontendVerification("secret", idle.fetcher)).toBe("dispatched");
  const dispatch = idle.calls.find((call) => call.method === "POST");
  expect(dispatch?.url).toBe(
    "https://api.github.com/repos/iamnalinor/hse-lecture-notes/actions/workflows/verify-frontend-deploy.yml/dispatches",
  );
  expect(dispatch?.auth).toBe("Bearer secret");
  expect(JSON.parse(dispatch?.body ?? "{}")).toEqual({ ref: "main", inputs: { worker: true } });

  for (const status of ["queued", "pending", "waiting", "requested"]) {
    const busy = fakeGitHub({ "per_page=10": runs([{ conclusion: "", updated_at: "", status }]) });
    expect(await dispatchFrontendVerification("secret", busy.fetcher)).toBe("already queued");
    expect(busy.calls.some((call) => call.method === "POST")).toBe(false);
  }
  const running = fakeGitHub({
    "per_page=10": runs([{ conclusion: "", updated_at: "", status: "in_progress" }]),
  });
  expect(await dispatchFrontendVerification("secret", running.fetcher)).toBe("dispatched");

  expect(await failureMessage(dispatchFrontendVerification(undefined, idle.fetcher))).toContain(
    "FRONTEND_VERIFY_GITHUB_TOKEN",
  );
  expect(await frontendVerificationBadge(undefined, idle.fetcher)).toMatchObject({
    color: "orange",
  });
  for (const status of [401, 403]) {
    const denied = mock().mockResolvedValue(new Response(null, { status }));
    expect(await failureMessage(dispatchFrontendVerification("expired", denied))).toContain(
      `HTTP ${status}`,
    );
  }
});

test("the badge shows the last result and its age, and turns orange when checks stop", async () => {
  const now = Date.parse("2026-12-18T12:00:00Z");
  const badge = async (conclusion: string, updated: string) =>
    await frontendVerificationBadge(
      "token",
      fakeGitHub({
        "status=completed": runs([{ conclusion, updated_at: updated }]),
        "/artifacts": { artifacts: [] },
      }).fetcher,
      now,
    );
  expect(await badge("success", "2026-12-18T11:57:00Z")).toEqual({
    schemaVersion: 1,
    label: "сайт",
    message: "совпадает с аттестацией · 3 мин назад",
    color: "brightgreen",
  });
  expect(await badge("failure", "2026-12-18T11:58:00Z")).toMatchObject({
    message: "не удалось проверить · 2 мин назад",
    color: "orange",
  });
  expect(await badge("cancelled", "2026-12-18T11:59:00Z")).toMatchObject({
    message: "не удалось проверить · 1 мин назад",
    color: "orange",
  });
  expect(await badge("success", "2026-12-18T11:30:00Z")).toMatchObject({
    color: "brightgreen",
  });
  expect(await badge("success", "2026-12-18T10:00:00Z")).toMatchObject({
    message: "нет проверок 120 мин",
    color: "orange",
  });
  expect(
    await frontendVerificationBadge(
      "token",
      fakeGitHub({ "status=completed": { total_count: 0, workflow_runs: [] } }).fetcher,
      now,
    ),
  ).toMatchObject({ message: "нет данных", color: "lightgrey" });
});

test("only the current attempt's mismatch artifact confirms a failure, never a timeout", async () => {
  const now = Date.parse("2026-12-18T12:00:00Z");
  for (const conclusion of ["failure", "timed_out"]) {
    const github = fakeGitHub({
      "status=completed": {
        workflow_runs: [{ id: 21, run_attempt: 2, conclusion, updated_at: "2026-12-18T11:58:00Z" }],
      },
      "status=success": runs([{ conclusion: "success", updated_at: "2026-12-18T11:50:00Z" }]),
      "/artifacts": { artifacts: [{ name: "frontend-verification-21-2-mismatch" }] },
    });
    const badge = await frontendVerificationBadge("token", github.fetcher, now);
    expect(badge.color).toBe(conclusion === "failure" ? "red" : "orange");
    expect(badge.message).toContain("11:50 UTC");
  }
});

test("cached data is served with each caller's own CORS headers and reflects denied dispatch", async () => {
  const github = fakeGitHub({
    "status=completed": runs([{ conclusion: "success", updated_at: new Date().toISOString() }]),
  });
  let saved: Response | undefined;
  const cache = {
    match: async () => {
      await Promise.resolve();
      return saved?.clone();
    },
    put: async (_key: Request, response: Response) => {
      saved = response;
      await Promise.resolve();
    },
  } as Pick<Cache, "match" | "put">;
  const DB = {
    prepare: () => ({ first: mock().mockResolvedValue("GitHub dispatch: HTTP 403") }),
  } as unknown as D1Database;
  for (const origin of ["https://hse.nalinor.dev", "https://hse-preview.nalinor.dev", null]) {
    const response = await badgeResponse(new URL("https://example.test/status"), origin, {
      env: { DB, FRONTEND_VERIFY_GITHUB_TOKEN: "token" },
      cache,
      fetcher: github.fetcher,
    });
    expect(response.headers.get("Access-Control-Allow-Origin")).toBe(origin);
    expect(response.headers.get("Vary")).toBe("Origin");
    expect(await response.json()).toMatchObject({ color: "orange" });
  }
  expect(github.calls).toHaveLength(1);
  expect(saved?.headers.has("Access-Control-Allow-Origin")).toBe(false);
});

test("dispatch failure is logged once until recovery, even when GET still works", async () => {
  const db = new Database(":memory:");
  db.run(
    await Bun.file(
      new URL("../migrations/0007_frontend_dispatch_error.sql", import.meta.url),
    ).text(),
  );
  const DB = {
    prepare: (sql: string) => {
      const run = (...args: string[]) => ({ meta: db.query(sql).run(...args) });
      return { run, bind: (...args: string[]) => ({ run: () => run(...args) }) };
    },
  } as unknown as D1Database;
  const log = spyOn(console, "error").mockImplementation(() => undefined);
  const github = fakeGitHub({ "per_page=10": runs([]) });
  const denied = async (input: Request | string | URL, init?: RequestInit) =>
    init?.method === "POST"
      ? new Response(null, { status: 403 })
      : await github.fetcher(input, init);
  const env = { DB, FRONTEND_VERIFY_GITHUB_TOKEN: "private-token" };
  try {
    await scheduleVerification(env, denied);
    await scheduleVerification(env, denied);
    expect(log).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(log.mock.calls)).not.toContain("private-token");
    expect(db.query("SELECT message FROM frontend_dispatch_error").get()).toEqual({
      message: "GitHub dispatch: HTTP 403",
    });
    await scheduleVerification(env, github.fetcher);
    expect(db.query("SELECT message FROM frontend_dispatch_error").get()).toBeNull();
    await scheduleVerification(env, denied);
    expect(log).toHaveBeenCalledTimes(2);
  } finally {
    log.mockRestore();
    db.close();
  }
});
