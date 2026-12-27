import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { beforeEach, expect, it, vi } from "vitest";

import { parseDocContext } from "#web/domain/chat/model.ts";
import { setChatOpen } from "#web/shared/chat/open-state.ts";
import { ChatPanel } from "#web/shared/chat/panel/panel.tsx";
import { makeAssistantMsg, makeUserMsg } from "#web/shared/chat/stream/helpers.ts";

const { state, typeset } = vi.hoisted(() => ({
  state: { draft: "", messages: [] as unknown[] },
  typeset: vi.fn(),
}));

vi.mock("#web/shared/chat/session/context.tsx", () => ({
  // As in the app: every render of the provider makes a new value with new actions.
  useChat: () => ({
    ...state,
    activeThreadId: "t",
    block: null,
    degraded: { active: false },
    docContext: parseDocContext("/"),
    isConfigured: true,
    isOpen: true,
    isStreaming: false,
    retryMessage: () => undefined,
    threadFailure: null,
    threads: [],
    tier: "guest",
    user: null,
  }),
}));
vi.mock("#web/shared/chat/composer/composer.tsx", () => ({ ChatComposer: () => null }));
vi.mock("#web/shared/chat/messages/ref-preview.tsx", () => ({ ChatRefPreview: () => null }));
vi.mock("#web/shared/reader/tex-math.tsx", () => ({
  TexMath: ({ tex }: { readonly tex: string }) => {
    typeset(tex);
    return <span>{tex}</span>;
  },
}));

beforeEach(() => {
  HTMLElement.prototype.scrollTo = vi.fn();
});

const client = new QueryClient();
const panel = () => (
  <MemoryRouter>
    <QueryClientProvider client={client}>
      <ChatPanel />
    </QueryClientProvider>
  </MemoryRouter>
);

it("does not typeset the answers again when the reader types a question", () => {
  const docContext = parseDocContext("/");
  state.messages = [
    { ...makeUserMsg("вопрос", null, docContext), id: "q" },
    {
      ...makeAssistantMsg(docContext),
      contentTex: "Пусть $x = 1$.",
      id: "a",
      runId: "r",
      status: "done",
    },
  ];
  const { rerender } = render(panel());
  expect(screen.getByText("x = 1")).toBeInTheDocument();
  const typesetOnce = typeset.mock.calls.length;

  state.draft = "а";
  rerender(panel());
  state.draft = "а если";
  rerender(panel());
  expect(typeset).toHaveBeenCalledTimes(typesetOnce);
});

it("drops the entrance keyframes when motion is reduced, so they cannot play later", () => {
  const list = Object.assign(new EventTarget(), { matches: false });
  vi.stubGlobal("matchMedia", () => list);
  state.messages = [];
  setChatOpen(true);
  try {
    render(panel());
    const drawer = screen.getByRole("complementary", { name: "Чат с ИИ" });
    expect(drawer).toHaveClass("ai-panel-enter");
    act(() => {
      list.matches = true;
      list.dispatchEvent(new Event("change"));
    });
    expect(drawer).not.toHaveClass("ai-panel-enter");
  } finally {
    setChatOpen(false);
    vi.unstubAllGlobals();
  }
});
