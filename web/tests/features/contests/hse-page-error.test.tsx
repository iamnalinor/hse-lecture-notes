import { providerError } from "@iamnalinor/better-judge/contract";
import { ContestAppProvider, createContestApp } from "@iamnalinor/better-judge/ui";
import { reactRouterAdapter } from "@iamnalinor/better-judge/ui/react-router";
import { QueryClient } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { expect, test, vi } from "vitest";

import { hseTransportError } from "#web/features/contests/hse-adapter/page-diagnostic.ts";
import { HsePageError } from "#web/features/contests/hse-page-error.tsx";
import { withLocalDetail } from "#web/features/contests/local-diagnostic.ts";

test.each([
  { kind: "timeout", title: "Таймаут запроса к серверу", hasRetryHint: false },
  { kind: "rateLimited", title: "Слишком много запросов", hasRetryHint: true },
] as const)("uses the approved local copy for $kind", async ({ kind, title, hasRetryHint }) => {
  const instance = { origin: "https://fixture.invalid", entryPath: "/judge" };
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const app = createContestApp({
    instance,
    queryClient,
    provider: { kind: "fixture", probe: vi.fn(), login: vi.fn(), contestInfo: vi.fn() },
  });
  const queryKey = ["fixture"] as const;
  const shape = { kind, retryable: false };
  const reason = withLocalDetail(providerError(shape, null), "Synthetic transport reason");
  const error = hseTransportError(
    shape,
    { cause: "fixture", operation: "hse-catalog", url: "https://fixture.invalid/hse/" },
    reason,
  );
  await expect(
    queryClient.query({
      queryKey,
      queryFn: () => {
        throw error;
      },
    }),
  ).rejects.toBe(error);
  try {
    render(
      <ContestAppProvider app={app} router={reactRouterAdapter()}>
        <HsePageError keys={[queryKey]}>Fixture fallback</HsePageError>
      </ContestAppProvider>,
    );
    expect(screen.getByRole("heading", { name: title })).toBeVisible();
    expect(
      screen.getByText(
        `${kind} (Synthetic transport reason) on https://fixture.invalid/hse/ by hse-catalog`,
      ),
    ).toBeVisible();
    expect(Boolean(screen.queryByText("Подожди немного и повтори", { exact: true }))).toBe(
      hasRetryHint,
    );
    expect(screen.queryByText(/Превышено время ожидания|Подожди немного и повтори\./u)).toBeNull();
    expect(screen.getByRole("button", { name: "Скопировать ошибку" })).toBeVisible();
  } finally {
    app.dispose();
  }
});
