import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { Link, MemoryRouter, useLocation } from "react-router";
import { afterEach, expect, it, vi } from "vitest";

import { DataHttpError } from "#web/api/data-client.ts";
import {
  type ChatBlock,
  type ChatDocContext,
  type ChatMessage,
  type ChatTier,
  parseDocContext,
} from "#web/domain/chat/model.ts";
import { TurnstileModal } from "#web/shared/captcha/turnstile-modal.tsx";
import { BottomCaption } from "#web/shared/chat/composer/composer-plates.tsx";
import { ChatCodeBlock } from "#web/shared/chat/messages/code-block.tsx";
import { ChatMessageView } from "#web/shared/chat/messages/message-view.tsx";
import responseVerbs from "#web/shared/chat/messages/response-verbs.json";
import { ChatPanel } from "#web/shared/chat/panel/panel.tsx";
import { ChatPanelHeader } from "#web/shared/chat/panel/parts.tsx";
import { ChatResizeHandle } from "#web/shared/chat/panel/resize-handle.tsx";
import { ChatToggleButton } from "#web/shared/chat/panel/toggle-button.tsx";
import { SelectionAskButton } from "#web/shared/chat/selection/ask-button.tsx";
import {
  applyMetaMessageIds,
  makeAssistantMsg,
  makeUserMsg,
} from "#web/shared/chat/stream/helpers.ts";

afterEach(() => vi.unstubAllEnvs());

const state: {
  activeThreadId?: string;
  docContext: ChatDocContext;
  messages: readonly ChatMessage[];
  tier: ChatTier;
  block?: ChatBlock | null;
  isThreadLoading?: boolean;
  isCheckingBrowser?: boolean;
  isStreaming?: boolean;
  canStop?: boolean;
} = {
  docContext: parseDocContext("/"),
  messages: [],
  tier: "guest",
};
vi.mock("#web/shared/chat/session/context.tsx", () => ({
  TURNSTILE_HOST_ID: "turnstile",
  useChat: () => ({
    block: null,
    ...state,
    isConfigured: true,
    threads: [],
    user: { id: 1, name: "Albert" },
    degraded: { active: false },
    threadFailure: null,
  }),
}));
vi.mock("#web/shared/chat/composer/composer.tsx", () => ({ ChatComposer: () => null }));
vi.mock("#web/shared/chat/messages/ref-preview.tsx", () => ({
  ChatRefPreview: () => null,
}));

const panelWithClient = (client: QueryClient) => (
  <MemoryRouter>
    <QueryClientProvider client={client}>
      <ChatPanel />
    </QueryClientProvider>
  </MemoryRouter>
);

it("keeps the user bubble mounted when the server assigns message IDs", () => {
  HTMLElement.prototype.scrollTo = vi.fn();
  state.messages = [
    makeUserMsg("вопрос", null, state.docContext),
    makeAssistantMsg(state.docContext),
  ];
  const client = new QueryClient();
  const view = render(panelWithClient(client));
  const bubble = screen.getByText("вопрос");
  state.messages = applyMetaMessageIds(state.messages, {
    assistantId: "assistant",
    runId: "run",
    userId: "user",
  });
  view.rerender(panelWithClient(client));
  expect(screen.getByText("вопрос")).toBe(bubble);
  expect(state.messages[0]?.id).toBe("user");
  vi.unstubAllGlobals();
});

it("shows regeneration only for the latest answer while keeping both copy buttons", () => {
  state.messages = ["Первый", "Второй"].flatMap((text) => [
    makeUserMsg(text, null, state.docContext),
    { ...makeAssistantMsg(state.docContext), status: "done" as const, contentTex: text },
  ]);
  try {
    render(
      <MemoryRouter>
        <QueryClientProvider client={new QueryClient()}>
          <ChatPanel />
        </QueryClientProvider>
      </MemoryRouter>,
    );
    expect(screen.getAllByRole("button", { name: "Скопировать ответ" })).toHaveLength(2);
    expect(screen.getByRole("button", { name: "Ответить заново" })).toBeEnabled();
  } finally {
    vi.unstubAllGlobals();
  }
});

it("hides the pending question retry while a chat block is active", () => {
  HTMLElement.prototype.scrollTo = vi.fn();
  state.messages = [
    {
      ...makeUserMsg("Не подтверждён", null, state.docContext),
      unsent: { kind: "unconfirmed", requestId: "pending" },
    },
    makeUserMsg("Другой вопрос", null, state.docContext),
    { ...makeAssistantMsg(state.docContext), status: "done", contentTex: "Ответ" },
  ];
  const client = new QueryClient();
  try {
    state.block = { code: "rate_limited" };
    const view = render(panelWithClient(client));
    expect(screen.queryByRole("button", { name: "Повторить" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Ответить заново" })).toBeNull();
    state.block = null;
    view.rerender(panelWithClient(client));
    expect(screen.getByRole("button", { name: "Повторить" })).toBeEnabled();
  } finally {
    state.block = null;
    vi.unstubAllGlobals();
  }
});

it("shows and copies the Markdown link of the current page", () => {
  const writeText = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal("navigator", { clipboard: { writeText } });
  state.messages = [];
  render(
    <MemoryRouter initialEntries={["/calculus/quiz_o_symbols/"]}>
      <QueryClientProvider client={new QueryClient()}>
        <ChatPanel />
      </QueryClientProvider>
    </MemoryRouter>,
  );
  const url = `${globalThis.location.origin}/calculus/quiz_o_symbols.md`;
  expect(screen.getByText(url)).toBeInTheDocument();
  expect(
    screen.getByRole("group", { name: "Ссылка для ChatGPT, Claude и других агентов" }),
  ).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Копировать ссылку" }));
  expect(writeText).toHaveBeenCalledWith(url);
  vi.unstubAllGlobals();
});

it("highlights streamed C code and copies its original text", async () => {
  const writeText = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal("navigator", { clipboard: { writeText } });
  const view = render(<ChatCodeBlock code="int" lang="c" />);
  const code = 'int main() { puts("<b>"); return 0; }';
  view.rerender(<ChatCodeBlock code={code} lang="C" />);
  await waitFor(() => {
    expect(screen.getByText("int")).toHaveAttribute("data-syntax", "kwd");
  });
  expect(view.container.querySelector("code")?.textContent).toBe(code);
  fireEvent.click(screen.getByRole("button", { name: "Скопировать код" }));
  expect(writeText).toHaveBeenCalledWith(code);
  vi.unstubAllGlobals();
});

it("preserves a drag within a click sequence and still resets after two genuine clicks", () => {
  const view = render(
    <aside>
      <ChatResizeHandle />
    </aside>,
  );
  const panel = screen.getByRole("complementary");
  const handle = screen.getByRole("button", { name: "Изменить ширину чата" });
  vi.spyOn(panel, "getBoundingClientRect").mockReturnValue(new DOMRect(624, 0, 400, 768));
  Object.defineProperties(handle, {
    setPointerCapture: { value: vi.fn() },
    hasPointerCapture: { value: () => true },
  });
  vi.spyOn(document.documentElement, "clientWidth", "get").mockReturnValue(1024);
  fireEvent.pointerDown(handle, { button: 0, clientX: 624, isPrimary: true, pointerId: 1 });
  fireEvent.lostPointerCapture(handle, { pointerId: 1 });
  fireEvent.click(handle, { detail: 1 });
  fireEvent.pointerDown(handle, { button: 0, clientX: 624, isPrimary: true, pointerId: 1 });
  fireEvent.pointerMove(handle, { clientX: 524, pointerId: 1 });
  fireEvent.lostPointerCapture(handle, { pointerId: 1 });
  fireEvent.click(handle, { detail: 2 });
  fireEvent.doubleClick(handle, { detail: 2 });
  expect(localStorage.getItem("hse_chat_width")).toBe("500px");

  fireEvent.pointerDown(handle, { button: 0, clientX: 524, isPrimary: true, pointerId: 1 });
  fireEvent.lostPointerCapture(handle, { pointerId: 1 });
  fireEvent.click(handle, { detail: 3 });
  expect(localStorage.getItem("hse_chat_width")).toBe("500px");
  fireEvent.pointerDown(handle, { button: 0, clientX: 524, isPrimary: true, pointerId: 1 });
  fireEvent.lostPointerCapture(handle, { pointerId: 1 });
  fireEvent.click(handle, { detail: 4 });
  expect(localStorage.getItem("hse_chat_width")).toBeNull();

  view.unmount();
  render(<ChatResizeHandle />);
  expect(document.documentElement.style.getPropertyValue("--chat-preferred-width")).toBe("");
  localStorage.removeItem("hse_chat_width");
  document.documentElement.style.removeProperty("--chat-preferred-width");
  vi.restoreAllMocks();
});

it.each(["Home", "double click"])("restores the CSS default width with %s", (trigger) => {
  const { style } = document.documentElement;
  localStorage.setItem("hse_chat_width", "500px");
  vi.spyOn(globalThis, "innerWidth", "get").mockReturnValue(760);
  try {
    render(<ChatResizeHandle />);
    const handle = screen.getByRole("button", { name: "Изменить ширину чата" });
    expect(style.getPropertyValue("--chat-preferred-width")).toBe("500px");

    if (trigger === "Home") {
      fireEvent.keyDown(handle, { key: "Home" });
    } else {
      fireEvent.click(handle, { detail: 1 });
      fireEvent.click(handle, { detail: 2 });
      fireEvent.doubleClick(handle, { detail: 2 });
    }

    expect(style.getPropertyValue("--chat-preferred-width")).toBe("");
    expect(localStorage.getItem("hse_chat_width")).toBeNull();
  } finally {
    localStorage.removeItem("hse_chat_width");
    style.removeProperty("--chat-preferred-width");
    vi.restoreAllMocks();
  }
});

it.each([
  ["/", false],
  ["/discrete", false],
  ["/programs/algebra", false],
  ["/calculus/kr1", true],
  ["/aiya/04_nov24_integer_operations", true],
] as const)("shows the chat and scopes selection on %s", async (path, material) => {
  vi.stubEnv("VITE_CHAT_API_URL", "https://api.test");
  state.docContext = parseDocContext(path);
  render(
    <>
      <div className="prose-notes">
        <p>Выделенный фрагмент конспекта</p>
      </div>
      <ChatToggleButton />
      <SelectionAskButton />
    </>,
  );
  expect(screen.getByRole("button", { name: "Чат" })).toBeInTheDocument();
  expect(
    screen.queryByRole("button", { name: "Спросить в чате, процитировав выделенное" }),
  ).toBeNull();
  const range = document.createRange();
  range.selectNodeContents(screen.getByText("Выделенный фрагмент конспекта"));
  Object.defineProperty(range, "getClientRects", { value: () => [new DOMRect(100, 80, 120, 20)] });
  const selection = globalThis.getSelection();
  selection?.removeAllRanges();
  selection?.addRange(range);
  vi.useFakeTimers();
  fireEvent.mouseUp(document);
  await act(() => vi.advanceTimersByTimeAsync(300));
  vi.useRealTimers();
  await waitFor(() => {
    const ask = screen.queryByRole("button", { name: "Спросить в чате, процитировав выделенное" });
    expect(ask !== null).toBe(material);
  });
  selection?.removeAllRanges();
});

const LocationProbe = () => {
  const location = useLocation();
  return (
    <output>
      {location.pathname}
      {location.hash}
    </output>
  );
};

const anchor = "thm:lec05:equiv";
const openCitation = (client: QueryClient) => {
  state.docContext = parseDocContext("/discrete/06_sets");
  state.messages = [
    {
      ...makeAssistantMsg(parseDocContext("/discrete")),
      status: "done",
      contentTex: `[теорема](#${anchor})`,
    },
  ];

  render(
    <MemoryRouter initialEntries={["/discrete/06_sets"]}>
      <QueryClientProvider client={client}>
        <ChatPanel />
        <LocationProbe />
        <Link to="/other">Next</Link>
      </QueryClientProvider>
    </MemoryRouter>,
  );
  fireEvent.click(screen.getByText("теорема"));
};
it("silently cancels a late index failure after navigation", async () => {
  const client = new QueryClient();
  const late = Promise.withResolvers<never>();
  vi.spyOn(client, "query").mockReturnValueOnce(late.promise);
  openCitation(client);
  fireEvent.click(screen.getByText("Next"));
  await screen.findByText("/other");
  await act(async () => {
    late.reject(new DataHttpError("index.json", 503));
    await Promise.resolve();
  });
  expect(screen.queryByRole("alert")).toBeNull();
});
it("explains a missing historical citation", async () => {
  const client = new QueryClient();
  client.setQueryData(["labels"], { discrete: {} });
  openCitation(client);
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "В этой версии конспекта такой ссылки нет",
  );
});
it("names an index failure and opens the citation on retry", async () => {
  const client = new QueryClient();
  client.setQueryData(["labels"], { discrete: { [anchor]: { weekId: "05_equivalence" } } });
  vi.spyOn(client, "query").mockRejectedValueOnce(new DataHttpError("index.json", 503));
  openCitation(client);
  expect(await screen.findByRole("alert")).toHaveTextContent("HTTP 503");
  fireEvent.click(screen.getByText("теорема"));
  expect(await screen.findByText(`/discrete/05_equivalence/#${anchor}`)).toBeInTheDocument();
  expect(screen.queryByRole("alert")).toBeNull();
});

it("clears a failed source jump on a thread change, including a late failure", async () => {
  HTMLElement.prototype.scrollTo = vi.fn();
  const client = new QueryClient();
  const late = Promise.withResolvers<never>();
  vi.spyOn(client, "query")
    .mockRejectedValueOnce(new Error("offline"))
    .mockReturnValueOnce(late.promise);
  state.activeThreadId = "first";
  state.docContext = parseDocContext("/discrete");
  state.messages = [
    { ...makeAssistantMsg(state.docContext), status: "done", contentTex: "[Источник](#missing)" },
  ];
  try {
    const view = render(panelWithClient(client));
    fireEvent.click(screen.getByText("Источник"));
    await screen.findByRole("alert");
    state.activeThreadId = "second";
    view.rerender(panelWithClient(client));
    expect(screen.queryByRole("alert")).toBeNull();
    fireEvent.click(screen.getByText("Источник"));
    state.activeThreadId = "first";
    view.rerender(panelWithClient(client));
    await act(async () => {
      late.reject(new Error("offline"));
      await Promise.resolve();
    });
    expect(screen.queryByRole("alert")).toBeNull();
  } finally {
    delete state.activeThreadId;
  }
});

it.each(["", "/algebra/exam1"])(
  "opens the exam overview from a saved citation with path %s",
  (path) => {
    state.docContext = parseDocContext("/algebra/exam1");
    state.messages = [
      {
        ...makeAssistantMsg(state.docContext),
        status: "done",
        contentTex: `[об экзамене](${path}#sec:exam1:${encodeURIComponent("об-экзамене")})`,
      },
    ];
    try {
      const view = render(
        <MemoryRouter initialEntries={["/algebra/exam1"]}>
          <QueryClientProvider client={new QueryClient()}>
            <section id="об-экзамене">
              <h1>Об экзамене</h1>
            </section>
            <ChatPanel />
          </QueryClientProvider>
        </MemoryRouter>,
      );
      const scroll = vi.fn();
      const section = view.getByRole("heading", { name: "Об экзамене" }).parentElement;
      if (section === null) {
        throw new Error("Missing exam section");
      }
      section.scrollIntoView = scroll;
      fireEvent.click(screen.getByText("об экзамене", { exact: true }));
      expect(scroll).toHaveBeenCalledOnce();
    } finally {
      vi.unstubAllGlobals();
    }
  },
);

it("opens the folds around a cited block before scrolling", () => {
  const anchor = "rem:lec09:step";
  const path = "/algebra/09_oct28_fsr";
  HTMLElement.prototype.scrollTo = vi.fn();
  const originalPage = state.docContext;
  const originalMessages = state.messages;
  state.docContext = parseDocContext(path);
  state.messages = [
    {
      ...makeAssistantMsg(state.docContext),
      status: "done",
      contentTex: `[Источник](${path}#${anchor})`,
    },
  ];
  try {
    const view = render(
      <MemoryRouter initialEntries={[path]}>
        <QueryClientProvider client={new QueryClient()}>
          <section>
            <details>
              <summary>Решение</summary>
              <details>
                <summary>Доказательство</summary>
                <p id="rem:lec09:step">Шаг доказательства</p>
              </details>
            </details>
          </section>
          <ChatPanel />
        </QueryClientProvider>
      </MemoryRouter>,
    );
    const target = view.container.querySelector(`#${CSS.escape(anchor)}`);
    if (target === null) {
      throw new Error("Missing citation target");
    }
    const folds = [...view.container.querySelectorAll("details")];
    const openFolds = () => folds.map((fold) => fold.open);
    expect(openFolds()).toEqual([false, false]);
    const scroll = vi.fn(openFolds);
    target.scrollIntoView = scroll;
    fireEvent.click(screen.getByRole("link", { name: "Источник" }));
    expect(scroll).toHaveBeenCalledOnce();
    expect(scroll).toHaveReturnedWith([true, true]);
  } finally {
    state.docContext = originalPage;
    state.messages = originalMessages;
    vi.unstubAllGlobals();
  }
});

it("shows the account switch caption only for an external account", () => {
  try {
    state.tier = "default";
    const caption = <BottomCaption mode="composer" nowMs={0} rateRemainSec={0} />;
    const view = render(caption);
    expect(screen.getByRole("button", { name: "Сменить аккаунт" })).toBeVisible();
    state.tier = "student";
    view.rerender(<BottomCaption mode="composer" nowMs={0} rateRemainSec={0} />);
    expect(screen.queryByText(/Ты вошел как/u)).toBeNull();
    expect(screen.queryByRole("button", { name: "Сменить аккаунт" })).toBeNull();
  } finally {
    state.tier = "guest";
  }
});

it("replaces stale messages with accessible skeletons until history is ready", () => {
  state.messages = [
    { ...makeAssistantMsg(state.docContext), status: "done", contentTex: "Old answer" },
  ];
  state.isThreadLoading = true;
  const panel = (
    <MemoryRouter>
      <QueryClientProvider client={new QueryClient()}>
        <ChatPanel />
      </QueryClientProvider>
    </MemoryRouter>
  );
  try {
    const view = render(panel);
    expect(screen.getByRole("status")).toHaveTextContent("Загружаю чат");
    expect(screen.getByRole("status")).toHaveAttribute("aria-busy", "true");
    expect(screen.queryByText("Old answer")).toBeNull();
    state.isThreadLoading = false;
    view.rerender(
      <MemoryRouter>
        <QueryClientProvider client={new QueryClient()}>
          <ChatPanel />
        </QueryClientProvider>
      </MemoryRouter>,
    );
    expect(screen.queryByText("Загружаю чат")).toBeNull();
    expect(screen.getByText("Old answer")).toBeVisible();
  } finally {
    state.isThreadLoading = false;
    vi.unstubAllGlobals();
  }
});

const statusPanel = () => (
  <MemoryRouter>
    <QueryClientProvider client={new QueryClient()}>
      <ChatPanel />
    </QueryClientProvider>
  </MemoryRouter>
);

it("rotates response words every five seconds while browser and background statuses stay fixed", async () => {
  vi.useFakeTimers();
  const random = vi.spyOn(Math, "random").mockReturnValue(0);
  state.messages = [makeAssistantMsg(state.docContext)];
  state.isCheckingBrowser = true;
  try {
    const view = render(statusPanel());
    const status = screen.getByText("Проверяю браузер…");
    await act(() => vi.advanceTimersByTime(10_000));
    expect(screen.getByText("Проверяю браузер…")).toBe(status);
    expect(status).toHaveClass("ai-steps-sum");
    expect(status.closest(".ai-steps")).toHaveClass("is-run");
    state.isCheckingBrowser = false;
    view.rerender(statusPanel());
    expect(screen.getByText(`${responseVerbs[0]}…`)).toBe(status);
    random.mockReturnValue(0.999);
    view.rerender(statusPanel());
    expect(screen.getByText(`${responseVerbs[0]}…`)).toBe(status);
    await act(() => vi.advanceTimersByTime(4999));
    expect(screen.getByText(`${responseVerbs[0]}…`)).toBe(status);
    await act(() => vi.advanceTimersByTime(1));
    expect(screen.getByText(`${responseVerbs.at(-1)}…`)).toBe(status);
    await act(() => vi.advanceTimersByTime(5000));
    expect(screen.getByText(`${responseVerbs.at(-2)}…`)).toBe(status);
    state.isStreaming = true;
    state.canStop = false;
    state.messages = state.messages.map((message) => ({
      ...message,
      contentTex: "Частичный ответ",
    }));
    view.rerender(statusPanel());
    expect(screen.getByText("Отвечаю в фоне…")).toBe(status);
    await act(() => vi.advanceTimersByTime(10_000));
    expect(screen.getByText("Отвечаю в фоне…")).toBe(status);
    expect(view.baseElement.querySelector(".ai-answer")).toHaveTextContent("Частичный ответ");
    state.canStop = true;
    state.messages = [makeAssistantMsg(state.docContext)];
    view.rerender(statusPanel());
    expect(screen.getByText(`${responseVerbs.at(-1)}…`)).toBeVisible();
    view.unmount();
  } finally {
    vi.useRealTimers();
    random.mockRestore();
    state.isCheckingBrowser = false;
    state.isStreaming = false;
    state.canStop = true;
    vi.unstubAllGlobals();
  }
});

it("keeps the Turnstile host and iframe mounted while toggling modal visibility", () => {
  const cancel = vi.fn();
  const view = render(<TurnstileModal cancelTurnstile={cancel} turnstileOpen={false} />);
  const host = document.querySelector("#hse-turnstile-host");
  const iframe = document.createElement("iframe");
  host?.append(iframe);
  expect(host?.closest(".ai-modal")).toHaveAttribute("inert");
  view.rerender(<TurnstileModal cancelTurnstile={cancel} turnstileOpen />);
  expect(document.querySelector("#hse-turnstile-host")).toBe(host);
  expect(host?.firstChild).toBe(iframe);
  expect(screen.getByRole("dialog")).toBeInTheDocument();
  view.rerender(<TurnstileModal cancelTurnstile={cancel} turnstileOpen={false} />);
  expect(host?.firstChild).toBe(iframe);
  expect(host?.closest(".ai-modal")).toHaveAttribute("aria-hidden", "true");
});

it("lets the verification dialog reopen during its delayed close", () => {
  vi.useFakeTimers();
  try {
    const cancel = vi.fn();
    const view = render(<TurnstileModal cancelTurnstile={cancel} turnstileOpen />);
    const dialog = screen.getByRole("dialog");
    view.rerender(<TurnstileModal cancelTurnstile={cancel} turnstileOpen={false} />);
    vi.advanceTimersByTime(149);
    expect(dialog).toHaveAttribute("open");

    view.rerender(<TurnstileModal cancelTurnstile={cancel} turnstileOpen />);
    vi.advanceTimersByTime(150);
    expect(dialog).toHaveAttribute("open");

    view.rerender(<TurnstileModal cancelTurnstile={cancel} turnstileOpen={false} />);
    vi.advanceTimersByTime(150);
    expect(dialog).not.toHaveAttribute("open");
  } finally {
    vi.useRealTimers();
  }
});

it("opens and closes browser verification immediately with reduced motion", () => {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: query === "(prefers-reduced-motion: reduce)",
  }));
  const cancel = vi.fn();
  const view = render(<TurnstileModal cancelTurnstile={cancel} turnstileOpen />);
  const dialog = screen.getByRole("dialog");
  expect(dialog).toHaveAttribute("data-state", "open");
  view.rerender(<TurnstileModal cancelTurnstile={cancel} turnstileOpen={false} />);
  expect(dialog).not.toHaveAttribute("open");
});

it("keeps a restored account signed in even if its cached tier is unknown", () => {
  state.tier = "guest";
  render(<ChatPanelHeader historyOpen={false} onClose={vi.fn()} onToggleHistory={vi.fn()} />);
  expect(screen.queryByRole("button", { name: "Войти" })).not.toBeInTheDocument();
});

it("shows a safe reason and one retry for an empty incomplete response", () => {
  const errorMessage = "Соединение с моделью оборвалось. Код: upstream_eof.";
  render(
    <ChatMessageView
      canRetry
      message={{ ...makeAssistantMsg(state.docContext), status: "incomplete", errorMessage }}
      onJumpToBlock={vi.fn()}
      onRetry={vi.fn()}
    />,
  );
  expect(screen.getByText(errorMessage)).toBeVisible();
  expect(screen.getByRole("button", { name: "Повторить" })).toBeEnabled();
  expect(screen.queryByRole("button", { name: "Ответить заново" })).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Скопировать ответ" })).not.toBeInTheDocument();
});
