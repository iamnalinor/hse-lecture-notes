import { onlineManager, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  act,
  cleanup,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { HASH_HEADER, MANIFEST_PATH } from "#web/domain/offline.ts";
import { OfflineStatus } from "#web/shared/offline/offline-status.tsx";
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

it("withdraws the offline confirmation when a recount fails", async () => {
  const { client, open } = mountStatus(
    Response.json({ version: "v", docs: [], files: {}, precache: [] }),
  );
  render(
    <QueryClientProvider client={client}>
      <OfflineStatus />
    </QueryClientProvider>,
  );
  const confirmation = await screen.findByText(/доступны офлайн/u);
  open.mockRejectedValue(new Error("storage"));
  await act(() => client.invalidateQueries({ queryKey: ["offline-count"] }));
  expect(await screen.findByRole("status")).toHaveTextContent("storage");
  expect(confirmation).not.toBeInTheDocument();
});

it("explains that saving waits for connectivity when clicked offline, then resumes online", async () => {
  vi.stubEnv("PROD", true);
  onlineManager.setOnline(false);
  const serviceWorker = Object.assign(new EventTarget(), {
    controller: {} as ServiceWorker,
    startMessages: vi.fn(),
  });
  vi.stubGlobal("navigator", { serviceWorker });

  const docPath = "data/algebra/01/fragment.html";
  const manifest = {
    docs: [{ files: [docPath], id: "algebra/01", kind: "notes" }],
    files: { [docPath]: "h1" },
    precache: [],
    sizes: { [docPath]: 1024 },
    version: "v1",
  };
  let isCached = false;
  vi.stubGlobal(
    "fetch",
    vi.fn<typeof fetch>((input) => {
      const url = input instanceof Request ? input.url : String(input);
      if (url.endsWith(MANIFEST_PATH)) {
        return Promise.resolve(Response.json(manifest));
      }
      isCached = true;
      return Promise.resolve(new Response("ok", { headers: { [HASH_HEADER]: "h1" } }));
    }),
  );
  vi.stubGlobal("caches", {
    open: vi.fn().mockResolvedValue({
      match: vi.fn(() =>
        Promise.resolve(
          isCached ? new Response("ok", { headers: { [HASH_HEADER]: "h1" } }) : undefined,
        ),
      ),
    }),
  });

  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <OfflineStatus />
    </QueryClientProvider>,
  );

  const button = await screen.findByRole("button", { name: /Сохранить офлайн/u });
  fireEvent.click(button);

  expect(await screen.findByRole("status")).toHaveTextContent(
    "Нет сети. Сохраним материалы, когда она появится.",
  );
  expect(screen.queryByText(/Сохраняем материалы/u)).not.toBeInTheDocument();

  act(() => {
    onlineManager.setOnline(true);
  });
  expect(await screen.findByText("Материалы доступны офлайн")).toBeInTheDocument();
});
