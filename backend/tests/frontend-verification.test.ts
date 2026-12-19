import { expect, test } from "bun:test";

import {
  dispatchFrontendVerification,
  frontendVerificationBadge,
} from "../src/frontend-verification";

function fakeGitHub(responses: Record<string, unknown>) {
  type Call = { url: string; method: string; auth: null | string; body: null | string };
  const calls: Call[] = [];
  const fetcher = async (input: Request | string | URL, init?: RequestInit) => {
    const url = String(input);
    const headers = new Headers(init?.headers);
    calls.push({
      url,
      method: init?.method ?? "GET",
      auth: headers.get("Authorization"),
      body: typeof init?.body === "string" ? init.body : null,
    });
    const key = Object.keys(responses).find((prefix) => url.includes(prefix));
    return key === undefined ? new Response(null, { status: 204 }) : Response.json(responses[key]);
  };
  return { calls, fetcher };
}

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
  expect(JSON.parse(dispatch?.body ?? "{}")).toEqual({ ref: "main" });

  for (const status of ["queued", "pending", "waiting", "requested"]) {
    const busy = fakeGitHub({ "per_page=10": runs([{ conclusion: "", updated_at: "", status }]) });
    expect(await dispatchFrontendVerification("secret", busy.fetcher)).toBe("already queued");
    expect(busy.calls.some((call) => call.method === "POST")).toBe(false);
  }
  const running = fakeGitHub({
    "per_page=10": runs([{ conclusion: "", updated_at: "", status: "in_progress" }]),
  });
  expect(await dispatchFrontendVerification("secret", running.fetcher)).toBe("dispatched");

  expect(await dispatchFrontendVerification(undefined, idle.fetcher)).toBe("no token");
});

test("the badge shows the last result and its age, and turns orange when checks stop", async () => {
  const now = Date.parse("2026-12-18T12:00:00Z");
  const badge = async (conclusion: string, updated: string) =>
    await frontendVerificationBadge(
      undefined,
      fakeGitHub({ "status=completed": runs([{ conclusion, updated_at: updated }]) }).fetcher,
      now,
    );
  expect(await badge("success", "2026-12-18T11:57:00Z")).toEqual({
    schemaVersion: 1,
    label: "сайт",
    message: "совпадает с аттестацией · 3 мин назад",
    color: "brightgreen",
  });
  expect(await badge("failure", "2026-12-18T11:58:00Z")).toMatchObject({
    message: "расхождение · 2 мин назад",
    color: "red",
  });
  expect(await badge("cancelled", "2026-12-18T11:59:00Z")).toMatchObject({
    message: "проверка прервана · 1 мин назад",
    color: "lightgrey",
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
      undefined,
      fakeGitHub({ "status=completed": { total_count: 0, workflow_runs: [] } }).fetcher,
      now,
    ),
  ).toMatchObject({ message: "нет данных", color: "lightgrey" });
});
