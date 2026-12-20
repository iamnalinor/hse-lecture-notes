import { expect, mock, spyOn, test } from "bun:test";

import { dispatchFrontendVerification, scheduleVerification } from "../src/frontend-verification";

function fakeGitHub(responses: Record<string, unknown>) {
  type Call = { url: string; method: string; auth: null | string; body: null | string };
  const calls: Call[] = [];
  const fetcher = async (input: Request | string | URL, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input);
    expect(init?.signal).toBeInstanceOf(AbortSignal);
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

test("logs each denied dispatch without storing state or exposing the token", async () => {
  const log = spyOn(console, "error").mockImplementation(() => undefined);
  const github = fakeGitHub({ "per_page=10": runs([]) });
  const denied = async (input: Request | string | URL, init?: RequestInit) =>
    init?.method === "POST"
      ? new Response(null, { status: 403 })
      : await github.fetcher(input, init);
  const env = { FRONTEND_VERIFY_GITHUB_TOKEN: "private-token" };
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
    await scheduleVerification(env, mock().mockRejectedValue(new Error("private-token")));
    expect(log).toHaveBeenLastCalledWith(expect.stringContaining("Dispatch unavailable"));
    expect(JSON.stringify(log.mock.calls)).not.toContain("private-token");
  } finally {
    log.mockRestore();
  }
});
