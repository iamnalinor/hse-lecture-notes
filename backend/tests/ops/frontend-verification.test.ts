import { expect, mock, spyOn, test } from "bun:test";

import {
  dispatchFrontendVerification,
  scheduleVerification,
} from "../../src/ops/frontend-verification";
import { SqliteD1Shim } from "../support/d1";

type FetchInput = Request | string | URL;

function fakeGitHub(responses: Record<string, unknown>) {
  type Call = { url: string; method: string; auth: null | string; body: null | string };
  const calls: Call[] = [];
  const replies: Record<string, unknown> = {
    ...responses,
    "/artifacts": { artifacts: [], total_count: 0 },
  };
  const fetcher = async (input: FetchInput, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input);
    expect(init?.signal).toBeInstanceOf(AbortSignal);
    const headers = new Headers(init?.headers);
    calls.push({
      url,
      method: init?.method ?? "GET",
      auth: headers.get("Authorization"),
      body: typeof init?.body === "string" ? init.body : null,
    });
    const key = Object.keys(replies).find((prefix) => url.includes(prefix));
    await Promise.resolve();
    const reply = key === undefined ? new Response(null, { status: 204 }) : replies[key];
    return reply instanceof Response ? reply : Response.json(reply);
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
  expect(await dispatchFrontendVerification("  secret\n", idle.fetcher)).toBe("dispatched");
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
  for (const status of [401, 403]) {
    const denied = mock().mockResolvedValue(new Response(null, { status }));
    expect(await failureMessage(dispatchFrontendVerification("expired", denied))).toContain(
      `HTTP ${status}`,
    );
  }
});

test("retries transient GitHub reads once, respecting rate limits, without repeating dispatch", async () => {
  const timers = globalThis as { setTimeout: (resolve: () => void, ms: number) => void };
  const wait = spyOn(timers, "setTimeout").mockImplementation((resolve) => {
    resolve();
  });
  try {
    for (const response of [
      new Response(null, { status: 503, headers: { "Retry-After": "9" } }),
      new Response(null, { status: 429 }),
    ]) {
      const fetcher = mock()
        .mockResolvedValueOnce(response)
        .mockResolvedValueOnce(Response.json(runs([])))
        .mockResolvedValueOnce(new Response(null, { status: 204 }));
      expect(await dispatchFrontendVerification("token", fetcher)).toBe("dispatched");
      expect(fetcher).toHaveBeenCalledTimes(3);
    }
    expect(wait.mock.calls.map(([, delay]) => delay)).toEqual([9000, 60_000]);
  } finally {
    wait.mockRestore();
  }
});

test("logs each denied dispatch without storing state or exposing the token", async () => {
  const log = spyOn(console, "error").mockImplementation(() => undefined);
  const github = fakeGitHub({ "per_page=10": runs([]) });
  const denied = async (input: FetchInput, init?: RequestInit) =>
    init?.method === "POST"
      ? new Response(null, { status: 403 })
      : await github.fetcher(input, init);
  const env = { DB: new SqliteD1Shim().asD1(), FRONTEND_VERIFY_GITHUB_TOKEN: "private-token" };
  try {
    await scheduleVerification(env, denied);
    await scheduleVerification(env, denied);
    await scheduleVerification(env, github.fetcher);
    expect(log).toHaveBeenCalledTimes(2);
    for (const [line] of log.mock.calls) {
      expect(JSON.parse(String(line))).toMatchObject({
        event: "frontend_verify_dispatch",
        level: "error",
        message: "GitHub dispatch: HTTP 403",
      });
    }
    const unavailable = mock().mockRejectedValue(new Error("private-token"));
    await scheduleVerification(env, async (input, init) =>
      init?.method === "POST"
        ? ((await unavailable()) as Response)
        : await github.fetcher(input, init),
    );
    expect(unavailable).toHaveBeenCalledTimes(1);
    expect(log).toHaveBeenLastCalledWith(expect.stringContaining("Dispatch unavailable"));
    expect(JSON.stringify(log.mock.calls)).not.toContain("private-token");
  } finally {
    log.mockRestore();
  }
});

test("alerts the owner once for repeated dispatch failures and keeps logging each failure", async () => {
  const log = spyOn(console, "error").mockImplementation(() => undefined);
  const env = {
    DB: new SqliteD1Shim().asD1(),
    FRONTEND_VERIFY_GITHUB_TOKEN: "private-token",
    TELEGRAM_BOT_TOKEN: "bot-secret",
    OWNER_TELEGRAM_ID: "42",
  };
  const github = fakeGitHub({ "per_page=10": runs([]), sendMessage: { ok: true } });
  const denied = async (input: FetchInput, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input);
    return url.endsWith("/dispatches")
      ? new Response(null, { status: 403 })
      : await github.fetcher(input, init);
  };
  try {
    await scheduleVerification(env, github.fetcher);
    expect(github.calls).toHaveLength(2);
    await scheduleVerification(env, denied);
    await scheduleVerification(env, denied);
    const alerts = github.calls.filter((call) => call.url.endsWith("/sendMessage"));
    expect(alerts).toHaveLength(1);
    expect(alerts[0]?.auth).toBeNull();
    const payload = JSON.parse(alerts[0]?.body ?? "{}") as { chat_id: string; text: string };
    expect(payload.chat_id).toBe("42");
    expect(payload.text).toContain("GitHub dispatch: HTTP 403");
    expect(alerts[0]?.body).not.toContain("private-token");
    expect(log).toHaveBeenCalledTimes(2);
  } finally {
    log.mockRestore();
  }
});

async function dispatchAlerts(minutesSinceRun: number, status: number) {
  const createdAt = new Date(Date.now() - minutesSinceRun * 60_000).toISOString();
  const [run] = runs([{ conclusion: "success", updated_at: createdAt }]).workflow_runs;
  const github = fakeGitHub({
    "per_page=10": { workflow_runs: [{ ...run, created_at: createdAt }] },
    "/dispatches": new Response(null, { status }),
    sendMessage: { ok: true },
  });
  const env = {
    DB: new SqliteD1Shim().asD1(),
    FRONTEND_VERIFY_GITHUB_TOKEN: "private-token",
    TELEGRAM_BOT_TOKEN: "bot-secret",
    OWNER_TELEGRAM_ID: "42",
  };
  await scheduleVerification(env, github.fetcher);
  return github.calls.filter((call) => call.url.endsWith("/sendMessage")).length;
}

test("a transient dispatch failure alerts only when the previous dispatch failed too", async () => {
  const log = spyOn(console, "error").mockImplementation(() => undefined);
  try {
    expect(await dispatchAlerts(5, 502)).toBe(0);
    expect(await dispatchAlerts(10, 502)).toBe(1);
    expect(await dispatchAlerts(5, 403)).toBe(1);
    expect(log).toHaveBeenCalledTimes(3);
  } finally {
    log.mockRestore();
  }
});

test("keeps the dispatch error when alert storage is unavailable", async () => {
  const log = spyOn(console, "error").mockImplementation(() => undefined);
  const github = fakeGitHub({});
  try {
    await scheduleVerification(
      {
        DB: new SqliteD1Shim(false).asD1(),
        TELEGRAM_BOT_TOKEN: "bot-secret",
        OWNER_TELEGRAM_ID: "42",
      },
      github.fetcher,
    );
    expect(github.calls).toHaveLength(0);
    expect(log).toHaveBeenCalledTimes(2);
    expect(log).toHaveBeenCalledWith(
      expect.stringContaining("Missing FRONTEND_VERIFY_GITHUB_TOKEN"),
    );
    expect(log).toHaveBeenCalledWith(expect.stringContaining("frontend_verify_alert"));
    expect(JSON.stringify(log.mock.calls)).not.toContain("bot-secret");
  } finally {
    log.mockRestore();
  }
});

test("reports each verification incident once, even while queued, and re-arms after success", async () => {
  const env = {
    DB: new SqliteD1Shim().asD1(),
    FRONTEND_VERIFY_GITHUB_TOKEN: "private-token",
    TELEGRAM_BOT_TOKEN: "bot-secret",
    OWNER_TELEGRAM_ID: "42",
  };
  const makeRun = (id: number, conclusion: string) => ({
    id,
    conclusion,
    updated_at: new Date(Date.UTC(2026, 11, 21, 0, id)).toISOString(),
  });
  const failure = makeRun(11, "failure");
  const poll = async (history: ReturnType<typeof runs>, isAccepted = true) => {
    const github = fakeGitHub({
      "verify-frontend-deploy.yml/runs": history,
      sendMessage: { ok: isAccepted },
    });
    await scheduleVerification(env, github.fetcher);
    return github.calls
      .filter((call) => call.url.endsWith("/sendMessage"))
      .map((call) => {
        expect(call.auth).toBeNull();
        expect(call.body).not.toContain("private-token");
        return (JSON.parse(call.body ?? "{}") as { text: string }).text;
      });
  };
  const incident = runs([{ ...failure, status: "queued" }, failure, makeRun(10, "success")]);
  const now = Date.now();
  const clock = spyOn(Date, "now").mockReturnValue(now);
  try {
    expect(await poll(incident, false)).toHaveLength(1);
    clock.mockReturnValue(now + 300_000);
    const sent = await poll(incident);
    expect(sent).toHaveLength(1);
    expect(sent.join(" ")).toContain("/runs/11");
    expect(await poll(incident)).toEqual([]);
    clock.mockReturnValue(now + 86_400_000);
    const ongoing = runs([makeRun(12, "failure")]);
    expect(await poll(ongoing)).toEqual([]);
    const recovery = makeRun(13, "success");
    expect(await poll(runs([recovery, failure]))).toEqual([]);
    const next = makeRun(14, "failure");
    const alerts = await poll(runs([next, recovery]));
    expect(alerts).toHaveLength(1);
    expect(alerts[0]).toContain("/runs/14");
  } finally {
    clock.mockRestore();
  }
});

const runAt = (id: number, conclusion: string) => ({
  id,
  run_attempt: 1,
  conclusion,
  updated_at: new Date(Date.UTC(2026, 11, 20, 0, id)).toISOString(),
});

function incidentPoller(db = new SqliteD1Shim()) {
  const env = {
    DB: db.asD1(),
    FRONTEND_VERIFY_GITHUB_TOKEN: "private-token",
    TELEGRAM_BOT_TOKEN: "bot-secret",
    OWNER_TELEGRAM_ID: "42",
  };
  return async (history: ReturnType<typeof runs>, extra: Record<string, unknown> = {}) => {
    const github = fakeGitHub({
      sendMessage: { ok: true },
      ...extra,
      "verify-frontend-deploy.yml/runs": history,
    });
    await scheduleVerification(env, github.fetcher);
    return github.calls.filter((call) => call.url.endsWith("/sendMessage"));
  };
}

test("a recovery before Telegram delivery still separates two GitHub incidents", async () => {
  const poll = incidentPoller();
  const first = runs([runAt(1, "failure")]);
  expect(await poll(first)).toHaveLength(1);
  const next = runs([runAt(3, "failure"), runAt(2, "success")]);
  expect(await poll(next)).toHaveLength(1);
  expect(await poll(next)).toHaveLength(0);
});

test("retries after recovery rolls out of the recent runs", async () => {
  const poll = incidentPoller();
  const first = runs([runAt(1, "failure")]);
  expect(await poll(first)).toHaveLength(1);
  const recovery = runAt(2, "success");
  const history = runs(Array.from({ length: 10 }, (_, i) => runAt(12 - i, "failure")));
  const older = { "status=success": runs([recovery]) };
  expect(await poll(history, older)).toHaveLength(1);
  expect(await poll(history, older)).toHaveLength(0);
});

function artifact(id: number, status: string, attempt = 1) {
  return {
    [`/runs/${id}/artifacts`]: {
      artifacts: [{ name: `frontend-verification-${id}-${attempt}-${status}` }],
      total_count: 1,
    },
  };
}

test("the legacy delivery marker cannot suppress the first mismatch after the upgrade", async () => {
  const db = new SqliteD1Shim();
  const legacy = { lastFrontendFailureAt: Date.parse(runAt(1, "failure").updated_at) };
  const seeded = db.sqlite
    .query("UPDATE service_config SET value_json = ? WHERE key = 'alerts_state'")
    .run(JSON.stringify(legacy));
  expect(seeded.changes).toBe(1);
  const poll = incidentPoller(db);
  const history = runs([runAt(2, "failure")]);
  const reason = artifact(2, "mismatch");
  expect(await poll(history, reason)).toHaveLength(1);
  expect(await poll(history, reason)).toEqual([]);
});

test("counts distinct unverified runs, skips pending work and resets on success", async () => {
  const poll = incidentPoller();
  const first = runAt(1, "failure");
  const second = runAt(2, "failure");
  const artifacts = { ...artifact(1, "unverified"), ...artifact(2, "unverified") };
  expect(await poll(runs([first]), artifacts)).toEqual([]);
  expect(await poll(runs([first]), artifacts)).toEqual([]);
  const next = runs([first, { ...runAt(3, ""), status: "in_progress" }, second]);
  const alerts = await poll(next, artifacts);
  expect(alerts).toHaveLength(1);
  expect(alerts[0]?.body).toContain("/runs/2");
  expect(alerts[0]?.body).toContain("два раза подряд");
  expect(await poll(next, artifacts)).toEqual([]);
  const recovered = runAt(3, "success");
  const third = runAt(4, "failure");
  const more = { ...artifacts, ...artifact(4, "unverified") };
  expect(await poll(runs([third, recovered, second, first]), more)).toEqual([]);
  const cancelled = runAt(5, "cancelled");
  expect(await poll(runs([cancelled, third, recovered]), more)).toHaveLength(1);
});

test("cancelled and timed-out runs count regardless of job or queue duration", async () => {
  const poll = incidentPoller();
  const first = runAt(1, "cancelled");
  expect(await poll(runs([first]))).toEqual([]);
  const second = runAt(2, "timed_out");
  expect(await poll(runs([second, first]))).toHaveLength(1);
  const next = runAt(4, "timed_out");
  const recovered = runAt(3, "success");
  expect(await poll(runs([next, recovered, first]))).toEqual([]);
  const cancelled = runAt(5, "cancelled");
  expect(await poll(runs([cancelled, next, recovered]))).toHaveLength(1);
});

for (const conclusion of ["cancelled", "timed_out"]) {
  test(`a ${conclusion} run still reports a mismatch from its current attempt`, async () => {
    const poll = incidentPoller();
    const interrupted = { ...runAt(1, conclusion), run_attempt: 2 };
    const history = runs([interrupted]);
    const reports = artifact(1, "mismatch", 2);
    const alerts = await poll(history, reports);
    expect(alerts).toHaveLength(1);
    expect(alerts[0]?.body).toContain("выявила расхождение");
    expect(await poll(history, reports)).toEqual([]);
  });

  test(`a ${conclusion} run without a current mismatch counts as one incomplete check`, async () => {
    for (const reports of [
      artifact(1, "mismatch"),
      artifact(1, "unverified", 2),
      { "/runs/1/artifacts": { total_count: 0, artifacts: [] } },
      { "/runs/1/artifacts": new Response(null, { status: 403 }) },
    ]) {
      const poll = incidentPoller();
      const interrupted = { ...runAt(1, conclusion), run_attempt: 2 };
      expect(await poll(runs([interrupted]), reports)).toEqual([]);
      const next = runs([runAt(2, "failure"), interrupted]);
      const alerts = await poll(next, { ...reports, ...artifact(2, "unverified") });
      expect(alerts).toHaveLength(1);
      expect(alerts[0]?.body).toContain("два раза подряд");
    }
  });
}

test("mismatch and missing, stale or unknown reasons alert immediately", async () => {
  for (const extra of [
    artifact(1, "mismatch"),
    artifact(1, "unknown"),
    artifact(1, "unverified", 2),
    {
      "/runs/1/artifacts": {
        artifacts: [
          { name: "frontend-verification-1-1-unverified" },
          { name: "frontend-verification-1-1-mismatch" },
        ],
        total_count: 2,
      },
    },
    { "/runs/1/artifacts": { artifacts: [] } },
    {},
  ]) {
    const poll = incidentPoller();
    const failure = runs([runAt(1, "failure")]);
    expect(await poll(failure, extra)).toHaveLength(1);
    expect(await poll(failure, extra)).toEqual([]);
  }
  const startup = runs([runAt(1, "startup_failure")]);
  expect(await incidentPoller()(startup)).toHaveLength(1);
  const rerun = { ...runAt(1, "failure"), run_attempt: 2 };
  expect(await incidentPoller()(runs([rerun]), artifact(1, "unverified", 2))).toEqual([]);
});

test("a real mismatch escalates an ongoing outage once, even between polls", async () => {
  const poll = incidentPoller();
  const first = runAt(1, "cancelled");
  const second = runAt(2, "timed_out");
  expect(await poll(runs([second, first]))).toHaveLength(1);
  const history = runs([runAt(4, "cancelled"), runAt(3, "failure"), second, first]);
  const alerts = await poll(history, artifact(3, "mismatch"));
  expect(alerts).toHaveLength(1);
  expect(alerts[0]?.body).toContain("/runs/3");
  expect(await poll(history, artifact(3, "mismatch"))).toEqual([]);
  const mismatch = runs([runAt(6, "failure")]);
  expect(await poll(mismatch, artifact(6, "mismatch"))).toEqual([]);
  const outage = runs([runAt(8, "timed_out"), runAt(7, "cancelled")]);
  expect(await poll(outage)).toEqual([]);
});

test("a mismatch follows an unknown reason once and takes priority over it", async () => {
  const poll = incidentPoller();
  const denied = { "/runs/2/artifacts": new Response(null, { status: 403 }) };
  const second = runAt(2, "failure");
  const unknown = await poll(runs([second]), denied);
  expect(unknown).toHaveLength(1);
  expect(unknown[0]?.body).toContain("Причину установить не удалось");
  const history = runs([runAt(4, "failure"), runAt(3, "failure"), second]);
  const reports = { ...artifact(4, "unknown"), ...artifact(3, "mismatch"), ...denied };
  const alerts = await poll(history, reports);
  expect(alerts).toHaveLength(1);
  expect(alerts[0]?.body).toContain("/runs/3");
  expect(await poll(history, reports)).toEqual([]);
  const later = runs([runAt(5, "failure")]);
  expect(await poll(later, artifact(5, "unknown"))).toEqual([]);
});

test("a denied report lookup leaves older runs to the next poll", async () => {
  const poll = incidentPoller();
  const history = runs([runAt(2, "cancelled"), runAt(1, "failure")]);
  const mismatch = artifact(1, "mismatch");
  const denied = { "/runs/2/artifacts": new Response(null, { status: 403 }), ...mismatch };
  expect(await poll(history, denied)).toEqual([]);
  const alerts = await poll(history, { ...artifact(2, "unverified"), ...mismatch });
  expect(alerts).toHaveLength(1);
  expect(alerts[0]?.body).toContain("/runs/1");
});

test("two interrupted runs alert even while their reports cannot be read", async () => {
  const poll = incidentPoller();
  const history = runs([runAt(2, "cancelled"), runAt(1, "timed_out")]);
  const denied = { "/runs/2/artifacts": new Response(null, { status: 403 }) };
  const alerts = await poll(history, denied);
  expect(alerts).toHaveLength(1);
  expect(alerts[0]?.body).toContain("два раза подряд");
});

test("retries a rejected outage alert after the lease expires", async () => {
  const poll = incidentPoller();
  const history = runs([runAt(2, "failure"), runAt(1, "cancelled")]);
  const reason = artifact(2, "unverified");
  const now = Date.now();
  const clock = spyOn(Date, "now").mockReturnValue(now);
  const log = spyOn(console, "error").mockImplementation(() => undefined);
  try {
    expect(await poll(history, { ...reason, sendMessage: { ok: false } })).toHaveLength(1);
    expect(await poll(history, reason)).toEqual([]);
    clock.mockReturnValue(now + 300_000);
    expect(await poll(history, reason)).toHaveLength(1);
    expect(await poll(history, reason)).toEqual([]);
  } finally {
    log.mockRestore();
    clock.mockRestore();
  }
});

test("logs delivery failures and GitHub status without exposing tokens or logging suppressed retries", async () => {
  const env = {
    DB: new SqliteD1Shim().asD1(),
    FRONTEND_VERIFY_GITHUB_TOKEN: "private-token",
    TELEGRAM_BOT_TOKEN: "bot-secret",
    OWNER_TELEGRAM_ID: "42",
  };
  const log = spyOn(console, "error").mockImplementation(() => undefined);
  const github = fakeGitHub({ "verify-frontend-deploy.yml/runs": runs([runAt(1, "failure")]) });
  const denied = async (input: FetchInput, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input);
    if (url.includes("/dispatches")) {
      return new Response("private-token", { status: 502 });
    }
    if (url.endsWith("/sendMessage")) {
      return new Response("bot-secret", { status: 403 });
    }
    return await github.fetcher(input, init);
  };
  try {
    await scheduleVerification(env, denied);
    await scheduleVerification(env, denied);
    const lines = log.mock.calls.map(([line]) => String(line));
    expect(lines.filter((line) => line.includes("workflow_alert"))).toHaveLength(1);
    expect(lines.join(" ")).toContain("403");
    expect(lines.join(" ")).toContain("GitHub dispatch: HTTP 502");
    expect(lines.join(" ")).not.toMatch(/private-token|bot-secret/u);
  } finally {
    log.mockRestore();
  }
});

test("tells of a run stuck in the queue, once in a while", async () => {
  const poll = incidentPoller();
  const queued = (hours: number) => ({
    ...runAt(20, ""),
    created_at: new Date(Date.now() - hours * 3_600_000).toISOString(),
    status: "pending",
  });
  const success = runAt(19, "success");
  const recent = runs([queued(1), success]);
  expect(await poll(recent)).toEqual([]);
  const stuck = runs([queued(3), success]);
  const alerts = await poll(stuck);
  expect(alerts).toHaveLength(1);
  expect(alerts[0]?.body).toContain("/runs/20");
  expect(await poll(stuck)).toEqual([]);
});
