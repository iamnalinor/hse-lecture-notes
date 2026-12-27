import { QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, expect, it, vi } from "vitest";

import { openChatMessageStream } from "#web/api/chat/stream.ts";
import { createQueryClient } from "#web/app/query-client.ts";
import { appRoutes } from "#web/app/router.tsx";
import { setChatOpen } from "#web/shared/chat/open-state.ts";

await vi.hoisted(async () => await import("../support/chat-session.tsx"));

vi.mock("#web/shared/layout/top-bar.tsx", async () => {
  const { ChatToggleButton } = await import("#web/shared/chat/panel/toggle-button.tsx");
  return { TopBar: ChatToggleButton };
});
vi.mock("#web/shared/layout/site-footer.tsx", () => ({ SiteFooter: () => null }));
vi.mock("#web/features/home/page.tsx", () => ({ Component: () => <h1>Курсы</h1> }));

afterEach(() => {
  vi.unstubAllEnvs();
  setChatOpen(false);
});

it("keeps a single unacknowledged send connected when the entry page replaces its skeleton", async () => {
  vi.stubEnv("VITE_CHAT_API_URL", "https://api.test");
  HTMLElement.prototype.scrollTo = vi.fn();
  vi.stubGlobal("scrollTo", vi.fn());
  const held = Promise.withResolvers<Response>();
  vi.stubGlobal("fetch", (url: string) => {
    if (url.endsWith("curriculum.json")) {
      return held.promise;
    }
    return Promise.resolve(Response.json(url.endsWith("courses.json") ? { lectures: {} } : {}));
  });
  const disconnect = vi.fn();
  const stop = vi.fn();
  vi.mocked(openChatMessageStream).mockReturnValue({ disconnect, stop });
  const client = createQueryClient();
  const router = createMemoryRouter(appRoutes(client));
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  fireEvent.click(screen.getByTitle("Чат с ИИ"));
  const input = await screen.findByRole("textbox", { name: "Сообщение в чат" });
  fireEvent.change(input, { target: { value: "Как найти корни?" } });
  fireEvent.click(screen.getByRole("button", { name: "Отправить" }));
  await waitFor(() => {
    expect(openChatMessageStream).toHaveBeenCalledOnce();
  });
  expect(router.state.initialized).toBe(false);
  held.resolve(Response.json({ title: "План", disciplines: [], categories: [], module_spans: [] }));
  await screen.findByRole("heading", { name: "Курсы" });
  await act(() => router.navigate("/unknown/page/with/segments"));
  await screen.findByRole("heading", { name: "Такой страницы нет" });
  expect(input).toBeInTheDocument();
  await act(() => router.navigate(-1));
  await screen.findByRole("heading", { name: "Курсы" });
  expect(disconnect).not.toHaveBeenCalled();
  expect(stop).not.toHaveBeenCalled();
  expect(openChatMessageStream).toHaveBeenCalledOnce();
  expect(input).toBeInTheDocument();
});
