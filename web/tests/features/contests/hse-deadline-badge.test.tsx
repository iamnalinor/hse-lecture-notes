import type { ContestSession, ContestStatus } from "@iamnalinor/better-judge/contract";

import {
  ContestAppProvider,
  contestQueryKeys,
  createContestApp,
  DeadlineBadge,
} from "@iamnalinor/better-judge/ui";
import { reactRouterAdapter } from "@iamnalinor/better-judge/ui/react-router";
import { QueryClient } from "@tanstack/react-query";
import { act, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, expect, test, vi } from "vitest";

import { hseDeadlineHeaderLabel } from "#web/features/contests/hse-adapter/hse-adapter.ts";

afterEach(() => {
  vi.useRealTimers();
});

test("transitions live from the standard deadline badge to 0.75x and 0.5x without reloading", async () => {
  vi.useFakeTimers();
  const deadline = Date.UTC(2026, 11, 26, 7, 0);
  const week = 7 * 24 * 3600 * 1000;
  vi.setSystemTime(deadline - 60_000);

  const instance = { origin: "https://fixture.invalid", entryPath: "/judge" };
  const ref = { instance, contestId: "840" };
  const user = { id: "u1", login: "hse26101", displayName: "Тест" };
  const status: ContestStatus = { ref, title: "ДЗ", languages: [], problems: [] };
  const deadlineNote = {
    at: deadline,
    title: "Дедлайн",
    formatHeaderLabel: (nowMs: number) => hseDeadlineHeaderLabel(deadline, nowMs),
  };
  const session: ContestSession = {
    ref,
    user,
    protocolDepth: "verdict",
    status: vi.fn<ContestSession["status"]>().mockResolvedValue(status),
    problem: vi.fn(),
    statement: vi.fn(),
    attachment: vi.fn(),
    submit: vi.fn(),
    runs: vi.fn(),
    run: vi.fn(),
    logout: vi.fn(),
    deadlines: {
      load: vi
        .fn<NonNullable<ContestSession["deadlines"]>["load"]>()
        .mockResolvedValue([deadlineNote]),
    },
  };
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  queryClient.setQueryData(contestQueryKeys.status(ref, user.id), status);
  queryClient.setQueryData(contestQueryKeys.deadlines(ref, user.id), [deadlineNote]);
  const app = createContestApp({
    instance,
    queryClient,
    provider: { kind: "fixture", probe: vi.fn(), login: vi.fn(), contestInfo: vi.fn() },
  });
  app.setSession(session);

  try {
    render(
      <MemoryRouter initialEntries={["/ejudge/contests/840/problem/1"]}>
        <ContestAppProvider app={app} router={reactRouterAdapter()}>
          <DeadlineBadge contestId="840" />
        </ContestAppProvider>
      </MemoryRouter>,
    );

    expect(screen.queryByText(/штрафом/u)).toBeNull();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_100);
    });
    expect(screen.getByText(/^До .+ со штрафом 0\.75x$/u)).toBeVisible();

    await act(async () => {
      vi.setSystemTime(deadline + week + 100);
      await vi.advanceTimersByTimeAsync(1000);
    });
    expect(screen.getByText("Загрузка со штрафом 0.5x")).toBeVisible();
  } finally {
    app.dispose();
  }
});
