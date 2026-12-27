import { onlineManager, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { useOfflineStatus } from "#web/shared/offline/use-offline-status.ts";

const mountStatus = (response: Response) => {
  vi.stubEnv("PROD", true);
  const serviceWorker = Object.assign(new EventTarget(), {
    controller: null,
    startMessages: vi.fn(),
  });
  vi.stubGlobal("navigator", { serviceWorker });
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(response));
  const open = vi.fn().mockResolvedValue({ match: vi.fn() });
  vi.stubGlobal("caches", { open });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const { result } = renderHook(useOfflineStatus, {
    wrapper: ({ children }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    ),
  });
  return { result, client, open };
};
afterEach(() => {
  cleanup();
  onlineManager.setOnline(true);
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});
it.each([
  [200, { name: "ZodError" }],
  [503, { message: "HTTP 503" }],
] as const)("exposes manifest errors for HTTP %s", async (status, expected) => {
  const { result } = mountStatus(Response.json({}, { status }));
  await waitFor(() => {
    expect(result.current.countError).toMatchObject(expected);
  });
});
it("reads the worker manifest and recounts cached files without connectivity", async () => {
  onlineManager.setOnline(false);
  const { result, client, open } = mountStatus(
    Response.json({ version: "v", docs: [], files: {}, precache: [] }),
  );
  await waitFor(() => {
    expect(result.current.count?.total).toBe(0);
  });
  await act(() => client.invalidateQueries({ queryKey: ["offline-count"] }));
  expect(open).toHaveBeenCalledTimes(2);
});
