import { QueryClient } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { disposeContestApp, getContestApp } from "#web/features/contests/app.ts";

beforeEach(() => {
  vi.stubEnv("VITE_CHAT_API_URL", "https://api.example.test");
});
afterEach(() => {
  disposeContestApp();
  vi.unstubAllEnvs();
});

describe("getContestApp", () => {
  it("is one app for the header and the screens, and keeps the site's query client", () => {
    const queryClient = new QueryClient();
    const app = getContestApp(queryClient);
    expect(getContestApp(new QueryClient())).toBe(app);
    expect(app.queryClient).toBe(queryClient);
  });

  it("is made again after it was disposed", () => {
    const first = getContestApp(new QueryClient());
    disposeContestApp();
    expect(getContestApp(new QueryClient())).not.toBe(first);
  });

  it("keeps the site's query errors thrown to the route away from the contest queries", () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { throwOnError: true } } });
    getContestApp(queryClient);
    expect(queryClient.getQueryDefaults(["bj", "catalog"]).throwOnError).toBe(false);
    expect(queryClient.getQueryDefaults(["curriculum"]).throwOnError).toBeUndefined();
  });

  it("talks to the contest.solutions instance", () => {
    expect(getContestApp(new QueryClient()).instance).toEqual({
      entryPath: "/cgi-bin/new-client",
      origin: "https://contest.solutions",
    });
  });
});
