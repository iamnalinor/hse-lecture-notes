import type { ReactNode } from "react";

import { act, renderHook, waitFor } from "@testing-library/react";
import { MemoryRouter, useNavigate } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { ChatBlock, ChatMessage } from "#web/domain/chat/model.ts";

import { TelegramLoginCancelled } from "#web/api/chat/abort.ts";
import {
  type ChatAccess,
  ensureChatAllowance,
  fetchChatRunStatus,
  fetchChatThread,
  loginViaTelegram,
  type ThreadResponse,
} from "#web/api/chat/client.ts";
import { readStoredAuth, saveDegraded } from "#web/api/chat/storage.ts";
import { type ActiveChatStream, openChatMessageStream } from "#web/api/chat/stream.ts";
import { cancelActiveTurnstile } from "#web/api/chat/widgets.ts";
import { CaptchaHost } from "#web/shared/captcha/captcha-host.tsx";
import { postChatLaunch } from "#web/shared/chat/launch-store.ts";
import { ChatProvider, useChat } from "#web/shared/chat/session/context.tsx";
import { forgetShownThreads } from "#web/shared/chat/session/use-thread-state.ts";
import { makeAssistantMsg, makeUserMsg } from "#web/shared/chat/stream/helpers.ts";

import { seedChatAuth } from "../../../support/chat-auth.ts";

vi.mock("#web/api/chat/client.ts", () => ({
  ensureChatAllowance: vi.fn(),
  fetchChatRunStatus: vi.fn(),
  fetchChatThread: vi.fn(),
  getChatEnvConfig: () => ({ apiUrl: "https://example.test" }),
  isChatConfigured: () => true,
  loginViaTelegram: vi.fn(),
}));
vi.mock("#web/api/chat/stream.ts", () => ({ openChatMessageStream: vi.fn() }));
vi.mock("#web/api/chat/widgets.ts", () => ({
  cancelActiveTurnstile: vi.fn(),
  warmupChatWidgets: vi.fn(),
  loadTelegramSdk: () => Promise.resolve(),
}));

const mount = () =>
  renderHook(() => useChat(), {
    wrapper: ({ children }: { readonly children: ReactNode }) => (
      <MemoryRouter>
        <ChatProvider>{children}</ChatProvider>
        <CaptchaHost />
      </MemoryRouter>
    ),
  }).result;

const mockLogin = (account: Awaited<ReturnType<typeof loginViaTelegram>>): void => {
  vi.mocked(loginViaTelegram).mockImplementationOnce(() => {
    seedChatAuth({ ...account, sessionToken: "session" });
    return Promise.resolve(account);
  });
};

const thread = (id: string, messages: readonly ChatMessage[] = []): ThreadResponse => ({
  requestedThreadMissing: false,
  thread: { id, title: id, messages, createdAt: 1, updatedAt: 1 },
  threads: [{ id, title: id, updatedAt: 1 }],
});

const allowance = {
  allowanceExpiresAt: Date.now() + 600_000,
  allowanceToken: "allowance",
  browserToken: "browser",
  tier: "guest",
  user: null,
} as const;

const refuseLatestSend = (block: ChatBlock): void => {
  const callbacks = vi.mocked(openChatMessageStream).mock.lastCall?.[2];
  expect(callbacks).toBeDefined();
  act(() => callbacks?.onError({ code: block.code, message: "Запрос отклонен.", block }));
};

it("detaches an active response for a new chat and ignores its late events", async () => {
  const chat = mount();
  await act(() => chat.current.send("first"));
  const first = vi.mocked(openChatMessageStream).mock.calls[0]?.[2];
  const connection = vi.mocked(openChatMessageStream).mock.results[0]?.value as
    | ActiveChatStream
    | undefined;
  act(() =>
    first?.onMeta({
      assistantMessageId: "a",
      userMessageId: "u",
      runId: "r",
      threadId: "t",
      threadTitle: "first",
      degraded: { active: false },
    }),
  );
  act(() => {
    chat.current.newChat();
  });
  expect(connection?.disconnect).toHaveBeenCalledOnce();
  expect(connection?.stop).not.toHaveBeenCalled();
  expect(chat.current.activeThreadId).toBeNull();
  expect(chat.current.isStreaming).toBe(false);
  expect(chat.current.messages).toHaveLength(0);
  await act(() => chat.current.send("second"));
  act(() => {
    first?.onDelta("old answer");
    first?.onDone({
      runId: "r",
      text: "old answer",
      status: "done",
      steps: [],
      block: null,
      degraded: { active: false },
    });
  });
  expect(chat.current.messages.at(-1)?.contentTex).toBe("");
  expect(chat.current.isStreaming).toBe(true);
  expect(vi.mocked(openChatMessageStream).mock.calls[1]?.[1]).toMatchObject({
    threadId: null,
    text: "second",
  });
});

it("can select history while the account's running answer is resumed, without its poll replacing the selection", async () => {
  vi.useFakeTimers();
  seedChatAuth({ browserToken: "browser" });
  const answer = { ...makeAssistantMsg({ course: "", docId: "" }), id: "a", runId: "r" };
  const status = Promise.withResolvers<Awaited<ReturnType<typeof fetchChatRunStatus>>>();
  vi.mocked(fetchChatRunStatus).mockReturnValueOnce(status.promise);
  vi.mocked(fetchChatThread)
    .mockResolvedValueOnce(thread("running", [answer]))
    .mockResolvedValueOnce(thread("other"));
  const chat = mount();
  await act(async () => {
    chat.current.toggle();
    await Promise.resolve();
  });
  expect(chat.current.isStreaming).toBe(true);
  await act(() => vi.advanceTimersToNextTimerAsync());
  expect(fetchChatRunStatus).toHaveBeenCalledExactlyOnceWith("r");
  await act(async () => {
    chat.current.selectThread("other");
    await Promise.resolve();
  });
  expect(chat.current.activeThreadId).toBe("other");
  expect(chat.current.isStreaming).toBe(false);
  await act(async () => {
    status.resolve({
      runId: "r",
      threadId: "running",
      assistantMessageId: "a",
      status: "done",
      expiresAt: 1000,
    });
    await Promise.resolve();
  });
  expect(chat.current.activeThreadId).toBe("other");
  expect(fetchChatThread).toHaveBeenCalledTimes(2);
});

it("does not let a detached allowance request overwrite the next chat or its checking status", async () => {
  const pending = Promise.withResolvers<typeof allowance>();
  vi.mocked(ensureChatAllowance).mockImplementationOnce((_hooks, options) => {
    options?.onChecking?.();
    return pending.promise;
  });
  const chat = mount();
  let sending: Promise<void> | undefined;
  act(() => {
    sending = chat.current.send("first");
  });
  act(() => {
    chat.current.newChat();
  });
  expect(chat.current.isCheckingBrowser).toBe(false);
  await act(() => chat.current.send("second"));
  await act(async () => {
    pending.resolve(allowance);
    await sending;
  });
  expect(chat.current.messages[0]?.contentTex).toBe("second");
  expect(chat.current.isStreaming).toBe(true);
  expect(openChatMessageStream).toHaveBeenCalledOnce();
});

const noHistory: ThreadResponse = { requestedThreadMissing: false, thread: null, threads: [] };

beforeEach(() => {
  vi.resetAllMocks();
  forgetShownThreads();
  localStorage.clear();
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
  vi.mocked(fetchChatThread).mockResolvedValue(noHistory);
  vi.mocked(ensureChatAllowance).mockResolvedValue(allowance);
  vi.mocked(openChatMessageStream).mockReturnValue({ stop: vi.fn(), disconnect: vi.fn() });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("discards another account's late history after a storage event", async () => {
  seedChatAuth({ browserToken: "browser" });
  seedChatAuth({ sessionToken: "account1", tier: "student", user: { id: 1, name: "one" } });
  const pending = Promise.withResolvers<ThreadResponse>();
  vi.mocked(fetchChatThread)
    .mockReturnValueOnce(pending.promise)
    .mockResolvedValueOnce(thread("two"));
  const chat = mount();
  await act(async () => {
    chat.current.toggle();
    await Promise.resolve();
  });
  await act(async () => {
    seedChatAuth({ sessionToken: "account2", tier: "student", user: { id: 2, name: "two" } });
    globalThis.dispatchEvent(new StorageEvent("storage", { key: "hse_chat_auth" }));
    await Promise.resolve();
  });
  expect(chat.current.activeThreadId).toBeNull();
  await act(async () => {
    pending.resolve(thread("one"));
    await pending.promise;
  });
  expect(chat.current.threads.map((t) => t.id)).toEqual(["two"]);
});

it("restores a refused retry without losing the saved answer", async () => {
  const chat = mount();
  await act(() => chat.current.send("Q"));
  const callbacks = vi.mocked(openChatMessageStream).mock.calls[0]?.[2];
  if (callbacks === undefined) {
    throw new Error("missing stream");
  }
  act(() => {
    callbacks.onMeta({
      assistantMessageId: "a",
      userMessageId: "u",
      runId: "r",
      threadId: "t",
      threadTitle: "title",
      degraded: { active: false },
    });
  });
  act(() => {
    callbacks.onDelta("answer");
  });
  expect(chat.current.activeThreadId).toBe("t");
  expect(fetchChatThread).not.toHaveBeenCalled();
  act(() => {
    callbacks.onDone({
      text: "answer",
      status: "done",
      steps: [],
      block: null,
      degraded: { active: false },
      runId: "r",
    });
  });
  const saved = chat.current.messages;
  await act(() => chat.current.retryMessage("a"));
  const retry = vi.mocked(openChatMessageStream).mock.calls.at(-1);
  expect(retry?.[1].retryAssistantMessageId).toBe("a");
  const first = vi.mocked(openChatMessageStream).mock.calls[0];
  expect(retry?.[1].clientRequestId).not.toBe(first?.[1].clientRequestId);
  act(() =>
    retry?.[2].onError({
      code: "blocked",
      message: "wait",
      block: { code: "service_unavailable" },
    }),
  );
  expect(chat.current.messages).toEqual(saved);
});

it("reuses the same request ID after a disconnect before meta", async () => {
  const chat = mount();
  await act(() => chat.current.send("Q"));
  act(() => vi.mocked(openChatMessageStream).mock.calls[0]?.[2].onCloseUnexpected());
  const last = chat.current.messages.at(-1);
  expect(last?.status).toBe("error");
  if (last === undefined) {
    throw new Error("missing answer");
  }
  await act(() => chat.current.retryMessage(last.id));
  expect(
    vi.mocked(openChatMessageStream).mock.calls.at(-1)?.[1].retryAssistantMessageId,
  ).toBeNull();
  const sends = vi.mocked(openChatMessageStream).mock.calls;
  expect(sends[1]?.[1].clientRequestId).toBe(sends[0]?.[1].clientRequestId);
  expect(chat.current.messages).toHaveLength(2);
});

it("opens a visit on the account's latest thread while its answer runs and polls it through a failed request to completion", async () => {
  vi.useFakeTimers();
  seedChatAuth({ browserToken: "browser" });
  const answer = { ...makeAssistantMsg({ course: "", docId: "" }), id: "assistant", runId: "run" };
  const user = makeUserMsg("Q", null, { course: "", docId: "" });
  vi.mocked(fetchChatThread)
    .mockResolvedValueOnce(thread("t", [user, answer]))
    .mockResolvedValueOnce(thread("t", [user, { ...answer, status: "done", contentTex: "A" }]));
  vi.mocked(fetchChatRunStatus).mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce({
    runId: "run",
    assistantMessageId: "assistant",
    threadId: "t",
    status: "done",
    expiresAt: 1000,
  });
  const chat = mount();
  await act(async () => {
    chat.current.toggle();
    await Promise.resolve();
  });
  expect(chat.current.isStreaming).toBe(true);
  expect(chat.current.canStop).toBe(false);
  await act(() => vi.advanceTimersByTimeAsync(4500));
  expect(chat.current.isStreaming).toBe(false);
  expect(chat.current.messages.at(-1)?.contentTex).toBe("A");
});

it("keeps the last stream’s degraded state while the next allowance is checked", async () => {
  const chat = mount();
  const degraded = { active: true, restoresAt: Date.now() + 60_000 };
  await act(() => chat.current.send("first"));
  act(() =>
    vi.mocked(openChatMessageStream).mock.calls[0]?.[2].onDone({
      degraded,
      block: null,
      runId: "r",
      status: "done",
      steps: [],
      text: "answer",
    }),
  );
  await act(() => chat.current.send("second"));
  expect(chat.current.degraded).toEqual(degraded);
});

it("keeps a refused question as unsent and unlocks a quota block at its deadline", async () => {
  vi.useFakeTimers();
  const chat = mount();
  await act(() => chat.current.send("draft"));
  refuseLatestSend({ code: "tier_quota_exceeded", nextAvailableAt: Date.now() + 1000 });
  expect(chat.current.draft).toBe("");
  expect(chat.current.messages.at(-1)).toMatchObject({ contentTex: "draft", status: "error" });
  expect(chat.current.block?.code).toBe("tier_quota_exceeded");
  await act(() => vi.advanceTimersByTimeAsync(1000));
  expect(chat.current.block).toBeNull();
  expect(chat.current.messages.at(-1)).toMatchObject({ contentTex: "draft", status: "error" });
});

it("sends the pending question once after an admission refusal and successful login", async () => {
  const chat = mount();
  act(() => {
    chat.current.toggle();
  });
  await act(() => chat.current.send("Мой вопрос"));
  refuseLatestSend({ code: "auth_required" });
  expect(chat.current.messages).toHaveLength(1);
  expect(chat.current.messages[0]).toMatchObject({
    role: "user",
    contentTex: "Мой вопрос",
    status: "error",
  });
  expect(chat.current.isStreaming).toBe(false);
  expect(chat.current.draft).toBe("");
  const signedIn = { ...allowance, tier: "student" as const, user: { id: 1, name: "one" } };
  mockLogin(signedIn);
  vi.mocked(ensureChatAllowance).mockResolvedValue(signedIn);
  const previousCalls = vi.mocked(openChatMessageStream).mock.calls.length;
  await act(() => chat.current.login());
  expect(vi.mocked(openChatMessageStream).mock.calls).toHaveLength(previousCalls + 1);
  expect(chat.current.draft).toBe("");
  expect(chat.current.messages.filter((m) => m.role === "user")).toHaveLength(1);
  expect(chat.current.messages[0]?.contentTex).toBe("Мой вопрос");
});

const chatWrapper = ({ children }: { readonly children: ReactNode }) => (
  <MemoryRouter>
    <ChatProvider>{children}</ChatProvider>
  </MemoryRouter>
);

it("keeps the draft when the loading shell's chat is replaced by the page's", () => {
  const wrapper = chatWrapper;
  const shell = renderHook(() => useChat(), { wrapper });
  act(() => {
    shell.result.current.setDraft("набираю, пока грузится страница");
  });
  shell.unmount();

  const page = renderHook(() => useChat(), { wrapper });
  expect(page.result.current.draft).toBe("набираю, пока грузится страница");
});

it("keeps the guest draft on login and clears it when switching between accounts", async () => {
  vi.mocked(loginViaTelegram).mockResolvedValueOnce({
    ...allowance,
    tier: "student",
    user: { id: 1, name: "one" },
  });
  const chat = mount();
  act(() => {
    chat.current.toggle();
  });
  await waitFor(() => {
    expect(chat.current.isLoginBusy).toBe(false);
  });
  const host = document.querySelector("#hse-turnstile-host");
  const iframe = document.createElement("iframe");
  host?.append(iframe);
  act(() => {
    chat.current.setDraft("my question");
  });
  await act(() => chat.current.login());
  expect(document.querySelector("#hse-turnstile-host")).toBe(host);
  expect(host?.firstChild).toBe(iframe);
  expect(chat.current.draft).toBe("my question");
  act(() => {
    seedChatAuth({ sessionToken: "other", tier: "student", user: { id: 2, name: "two" } });
    globalThis.dispatchEvent(new StorageEvent("storage", { key: "hse_chat_auth" }));
  });
  expect(chat.current.draft).toBe("");
});

it("keeps the open conversation visible across navigation, including after streaming finishes", async () => {
  const view = renderHook(() => ({ chat: useChat(), go: useNavigate() }), {
    wrapper: ({ children }: { readonly children: ReactNode }) => (
      <MemoryRouter>
        <ChatProvider>{children}</ChatProvider>
      </MemoryRouter>
    ),
  }).result;
  act(() => {
    view.current.chat.toggle();
  });
  await act(() => view.current.chat.send("Первый вопрос"));
  const call = vi.mocked(openChatMessageStream).mock.calls[0];
  if (call === undefined) {
    throw new Error("missing stream");
  }
  expect(call[1]).toMatchObject({ course: "", docId: "" });
  act(() => {
    call[2].onMeta({
      assistantMessageId: "a",
      userMessageId: "u",
      threadId: "t",
      threadTitle: "Первый вопрос",
      runId: "r",
      degraded: { active: false },
    });
    call[2].onTitle("t", "Индукция");
  });
  await act(async () => {
    await view.current.go("/algebra");
  });
  expect(view.current.chat.isStreaming).toBe(true);
  expect(view.current.chat.threads[0]?.generatedTitle).toBe("Индукция");
  act(() => {
    call[2].onDone({
      runId: "r",
      status: "done",
      text: "Ответ",
      steps: [],
      degraded: { active: false },
      block: null,
    });
  });
  await act(() => view.current.chat.send("А здесь?"));
  expect(vi.mocked(openChatMessageStream).mock.calls[1]?.[1]).toMatchObject({
    threadId: "t",
    course: "algebra",
    docId: "",
  });
  expect(view.current.chat.messages).toHaveLength(4);
  expect(view.current.chat.messages[0]?.page).toEqual({ course: "", docId: "" });
  expect(view.current.chat.isOpen).toBe(true);
  expect(document.documentElement).toHaveClass("ai-open");
});

it("opens the next visit on a new chat, with the conversation left in history", async () => {
  const conversation = thread("t", [makeUserMsg("Первый вопрос", null, { course: "", docId: "" })]);
  const first = renderHook(() => useChat(), { wrapper: chatWrapper });
  act(() => {
    first.result.current.toggle();
  });
  await act(() => first.result.current.send("Первый вопрос"));
  const call = vi.mocked(openChatMessageStream).mock.calls[0];
  if (call === undefined) {
    throw new Error("missing stream");
  }
  act(() => {
    call[2].onMeta({
      assistantMessageId: "a",
      userMessageId: "u",
      threadId: "t",
      threadTitle: "Первый вопрос",
      runId: "r",
      degraded: { active: false },
    });
  });
  expect(first.result.current.activeThreadId).toBe("t");
  first.unmount();
  // The page is loaded again.
  forgetShownThreads();
  seedChatAuth({ browserToken: "browser" });
  vi.mocked(fetchChatThread).mockResolvedValue(conversation);

  const second = mount();
  await act(async () => {
    second.current.toggle();
    await Promise.resolve();
  });
  expect(fetchChatThread).toHaveBeenLastCalledWith(null);
  expect(second.current.activeThreadId).toBeNull();
  expect(second.current.messages).toHaveLength(0);
  expect(second.current.threads.map((item) => item.id)).toEqual(["t"]);
});

it("loads the next history page without replacing the open thread", async () => {
  seedChatAuth({ browserToken: "browser" });
  const first = thread("z");
  vi.mocked(fetchChatThread)
    .mockResolvedValueOnce({ ...first, hasMore: true })
    .mockResolvedValueOnce({ ...thread("a"), thread: null, hasMore: false });
  const chat = mount();
  await act(async () => {
    chat.current.toggle();
    await Promise.resolve();
  });
  await act(() => chat.current.loadMore());
  expect(fetchChatThread).toHaveBeenLastCalledWith(null, first.threads[0]);
  expect(chat.current.threads.map((item) => item.id)).toEqual(["z", "a"]);
  expect(chat.current.activeThreadId).toBeNull();
  expect(chat.current.hasMore).toBe(false);
});

it("keeps the history selection when the chat mounts again in the same page load, and forgets it for a new chat", async () => {
  seedChatAuth({ browserToken: "browser" });
  vi.mocked(fetchChatThread).mockImplementation((id) => Promise.resolve(thread(id ?? "latest")));
  const first = mount();
  await act(async () => {
    first.current.toggle();
    await Promise.resolve();
  });
  expect(first.current.activeThreadId).toBeNull();
  await act(async () => {
    first.current.selectThread("chosen");
    await Promise.resolve();
  });
  expect(first.current.activeThreadId).toBe("chosen");
  const second = mount();
  await act(async () => {
    second.current.toggle();
    await Promise.resolve();
  });
  expect(second.current.activeThreadId).toBe("chosen");
  act(() => {
    second.current.newChat();
  });
  const third = mount();
  await act(async () => {
    third.current.toggle();
    await Promise.resolve();
  });
  expect(third.current.activeThreadId).toBeNull();
});

it("keeps the conversation opened from history across pages, also after closing and reopening the panel", async () => {
  seedChatAuth({ browserToken: "browser" });
  const answer = { ...makeAssistantMsg({ course: "", docId: "" }), status: "done" as const };
  vi.mocked(fetchChatThread).mockImplementation((id) =>
    Promise.resolve(id === null ? noHistory : thread("chosen", [answer])),
  );
  const { result } = renderHook(() => ({ chat: useChat(), go: useNavigate() }), {
    wrapper: ({ children }: { readonly children: ReactNode }) => (
      <MemoryRouter>
        <ChatProvider>{children}</ChatProvider>
      </MemoryRouter>
    ),
  });
  await act(async () => {
    result.current.chat.toggle();
    await Promise.resolve();
  });
  // A visit starts on a new chat; the earlier conversation is one of the threads in history.
  expect(result.current.chat.activeThreadId).toBeNull();
  await act(async () => {
    result.current.chat.selectThread("chosen");
    await Promise.resolve();
  });
  const messages = result.current.chat.messages;
  await act(async () => {
    await result.current.go("/algebra");
  });
  expect(result.current.chat.messages).toBe(messages);
  expect(result.current.chat.activeThreadId).toBe("chosen");
  expect(result.current.chat.isOpen).toBe(true);
  expect(document.documentElement).toHaveClass("ai-open");
  act(() => {
    result.current.chat.close();
  });
  await act(async () => {
    result.current.chat.toggle();
    await Promise.resolve();
  });
  expect(result.current.chat.activeThreadId).toBe("chosen");
  expect(fetchChatThread).toHaveBeenCalledTimes(2);
});

it("tracks loading while opening the chat or selecting a conversation and ends it with a failure", async () => {
  seedChatAuth({ browserToken: "browser" });
  const opened = Promise.withResolvers<ThreadResponse>();
  const selected = Promise.withResolvers<ThreadResponse>();
  vi.mocked(fetchChatThread)
    .mockReturnValueOnce(opened.promise)
    .mockReturnValueOnce(selected.promise);
  const chat = mount();
  await act(async () => {
    chat.current.toggle();
    await Promise.resolve();
  });
  expect(chat.current.isThreadLoading).toBe(true);
  await act(async () => {
    opened.resolve(noHistory);
    await Promise.resolve();
  });
  expect(chat.current.isThreadLoading).toBe(false);
  act(() => {
    chat.current.selectThread("chosen");
  });
  expect(chat.current.isThreadLoading).toBe(true);
  await act(async () => {
    selected.reject(new Error("offline"));
    await Promise.resolve();
  });
  expect(chat.current.isThreadLoading).toBe(false);
  expect(chat.current.isThreadFailed).toBe(true);
  expect(chat.current.activeThreadId).toBe("chosen");
});

it("shows local browser verification only for a sent message that needs allowance", async () => {
  const pending = Promise.withResolvers<typeof allowance>();
  vi.mocked(ensureChatAllowance).mockImplementationOnce((_hooks, options) => {
    options?.onChecking?.();
    return pending.promise;
  });
  const chat = mount();
  expect(chat.current.isCheckingBrowser).toBe(false);
  let sending: Promise<void> | undefined;
  act(() => {
    sending = chat.current.send("question");
  });
  expect(chat.current.isCheckingBrowser).toBe(true);
  expect(chat.current.messages.at(-1)?.status).toBe("running");
  await act(async () => {
    pending.resolve(allowance);
    await sending;
  });
  expect(chat.current.isCheckingBrowser).toBe(false);
  expect(openChatMessageStream).toHaveBeenCalledOnce();
});

it("keeps loading a history selection while the panel is closed and shows it when reopened", async () => {
  seedChatAuth({ browserToken: "browser" });
  const selected = Promise.withResolvers<ThreadResponse>();
  vi.mocked(fetchChatThread).mockResolvedValueOnce(noHistory).mockReturnValueOnce(selected.promise);
  const chat = mount();
  await act(async () => {
    chat.current.toggle();
    await Promise.resolve();
  });
  expect(chat.current.activeThreadId).toBeNull();
  act(() => {
    chat.current.selectThread("chosen");
  });
  act(() => {
    chat.current.close();
  });
  expect(chat.current.isThreadLoading).toBe(true);
  await act(async () => {
    selected.resolve(thread("chosen"));
    await Promise.resolve();
  });
  act(() => {
    chat.current.toggle();
  });
  expect(chat.current.isThreadLoading).toBe(false);
  expect(chat.current.activeThreadId).toBe("chosen");
  await act(() => chat.current.send("next"));
  expect(vi.mocked(openChatMessageStream).mock.calls[0]?.[1]).toMatchObject({ threadId: "chosen" });
});

it("clears browser verification and restores the draft when a pre-stream request is stopped", async () => {
  vi.mocked(ensureChatAllowance).mockImplementationOnce(async (_hooks, options) => {
    options?.onChecking?.();
    return await new Promise((_resolve, reject) => {
      options?.signal?.addEventListener(
        "abort",
        () => {
          reject(new Error("stopped"));
        },
        { once: true },
      );
    });
  });
  const chat = mount();
  let sending: Promise<void> | undefined;
  act(() => {
    sending = chat.current.send("draft");
  });
  expect(chat.current.isCheckingBrowser).toBe(true);
  await act(async () => {
    chat.current.setDraft("следующий");
    chat.current.stop();
    await sending;
  });
  expect(chat.current.isCheckingBrowser).toBe(false);
  expect(chat.current.isStreaming).toBe(false);
  expect(chat.current.draft).toBe("следующий");
  const unsent = chat.current.messages[0];
  if (unsent === undefined) {
    throw new Error("Expected an unsent question");
  }
  expect(unsent).toMatchObject({ contentTex: "draft", status: "error" });
  expect(openChatMessageStream).not.toHaveBeenCalled();
  await act(() => chat.current.retryMessage(unsent.id));
  expect(vi.mocked(openChatMessageStream).mock.calls.at(-1)?.[1].text).toBe("draft");
  expect(chat.current.draft).toBe("следующий");
});

it("shows the already known degraded quota immediately and keeps it scoped to the account", () => {
  const degraded = { active: true, restoresAt: Date.now() + 120_000 };
  seedChatAuth({ sessionToken: "one", tier: "student", user: { id: 1, name: "one" } });
  saveDegraded(degraded);
  const first = mount();
  expect(first.current.degraded).toEqual(degraded);
  expect(ensureChatAllowance).not.toHaveBeenCalled();
  seedChatAuth({ sessionToken: "two", tier: "student", user: { id: 2, name: "two" } });
  const second = mount();
  expect(second.current.degraded).toEqual({ active: false });
});

it.each(["", "Новый черновик"])(
  "restores a context-size rejection without overwriting a newer draft: %s",
  async (newDraft) => {
    const chat = mount();
    await act(() => chat.current.send("Исходный вопрос"));
    act(() => {
      chat.current.setDraft(newDraft);
    });
    act(() =>
      vi.mocked(openChatMessageStream).mock.calls[0]?.[2].onError({
        code: "context_too_large",
        message: "Контекст слишком большой",
      }),
    );
    expect(chat.current.draft).toBe(newDraft === "" ? "Исходный вопрос" : newDraft);
    expect(chat.current.isStreaming).toBe(false);
    expect(chat.current.messages.at(-1)?.errorMessage).toBe("Контекст слишком большой");
  },
);

it("does not automatically send an edited pending draft after login", async () => {
  const chat = mount();
  act(() => {
    chat.current.toggle();
  });
  await act(() => chat.current.send("Старый вопрос"));
  refuseLatestSend({ code: "auth_required" });
  act(() => {
    chat.current.setDraft("Новый вопрос");
  });
  const signedIn = { ...allowance, tier: "student" as const, user: { id: 1, name: "one" } };
  mockLogin(signedIn);
  vi.mocked(ensureChatAllowance).mockResolvedValue(signedIn);
  await act(() => chat.current.login());
  expect(openChatMessageStream).toHaveBeenCalledOnce();
  expect(chat.current.draft).toBe("Новый вопрос");
});
it("resumes the original migrated thread after its history is restored", async () => {
  seedChatAuth({ browserToken: "browser" });
  vi.mocked(fetchChatThread).mockResolvedValue(thread("g"));
  const chat = mount();
  await act(async () => {
    chat.current.toggle();
    await Promise.resolve();
  });
  await act(async () => {
    chat.current.selectThread("g");
    await Promise.resolve();
  });
  await act(() => chat.current.send("Неотправленный вопрос"));
  refuseLatestSend({ code: "auth_required" });
  const signedIn = { ...allowance, tier: "student" as const, user: { id: 1, name: "one" } };
  mockLogin(signedIn);
  vi.mocked(ensureChatAllowance).mockResolvedValue(signedIn);
  await act(async () => {
    await chat.current.login();
    await Promise.resolve();
  });
  expect(openChatMessageStream).toHaveBeenCalledTimes(2);
  expect(vi.mocked(openChatMessageStream).mock.lastCall?.[1]).toMatchObject({
    threadId: "g",
    text: "Неотправленный вопрос",
  });
  expect(chat.current.draft).toBe("");
  expect(
    chat.current.messages.filter((m) => m.contentTex === "Неотправленный вопрос"),
  ).toHaveLength(1);
});

it("resumes a pending question of a new chat after login, away from the account's running answer", async () => {
  seedChatAuth({ browserToken: "browser" });
  vi.mocked(fetchChatThread).mockResolvedValue(noHistory);
  const chat = mount();
  await act(async () => {
    chat.current.toggle();
    await Promise.resolve();
  });
  await act(() => chat.current.send("Неотправленный вопрос"));
  refuseLatestSend({ code: "auth_required" });
  const signedIn = { ...allowance, tier: "student" as const, user: { id: 1, name: "one" } };
  mockLogin(signedIn);
  vi.mocked(ensureChatAllowance).mockResolvedValue(signedIn);
  // The account left another conversation while its answer was still running.
  const answer = { ...makeAssistantMsg({ course: "", docId: "" }), id: "a", runId: "r" };
  vi.mocked(fetchChatThread).mockResolvedValue(thread("running", [answer]));
  await act(async () => {
    await chat.current.login();
    await Promise.resolve();
  });
  expect(openChatMessageStream).toHaveBeenCalledTimes(2);
  expect(vi.mocked(openChatMessageStream).mock.lastCall?.[1]).toMatchObject({
    threadId: null,
    text: "Неотправленный вопрос",
  });
  expect(chat.current.activeThreadId).toBeNull();
  expect(chat.current.messages.map((message) => message.id)).not.toContain("a");
  expect(fetchChatRunStatus).not.toHaveBeenCalled();
});

it("preserves the server failure reason in terminal events", async () => {
  const chat = mount();
  await act(() => chat.current.send("question"));
  const callbacks = vi.mocked(openChatMessageStream).mock.calls[0]?.[2];
  act(() =>
    callbacks?.onDone({
      runId: "r",
      status: "error",
      text: "",
      steps: [],
      block: null,
      degraded: { active: false },
      errorMessage: "Внутренняя ошибка сервера. Код: internal_error.",
    }),
  );
  expect(chat.current.messages.at(-1)?.errorMessage).toBe(
    "Внутренняя ошибка сервера. Код: internal_error.",
  );
});

it("does not resume an old pending question after navigation during login", async () => {
  const login = Promise.withResolvers<Awaited<ReturnType<typeof loginViaTelegram>>>();
  vi.mocked(loginViaTelegram).mockReturnValueOnce(login.promise);
  const view = renderHook(() => ({ chat: useChat(), go: useNavigate() }), {
    wrapper: ({ children }: { readonly children: ReactNode }) => (
      <MemoryRouter>
        <ChatProvider>{children}</ChatProvider>
      </MemoryRouter>
    ),
  }).result;
  act(() => {
    view.current.chat.toggle();
  });
  await act(() => view.current.chat.send("pending question"));
  refuseLatestSend({ code: "guest_budget_exceeded" });
  let signingIn: Promise<void> | undefined;
  act(() => {
    signingIn = view.current.chat.login();
  });
  await act(() => view.current.go("/algebra"));
  await act(async () => {
    login.resolve({ ...allowance, tier: "student", user: { id: 7, name: "Student" } });
    await signingIn;
  });
  expect(openChatMessageStream).toHaveBeenCalledOnce();
});

it.each(["allowance", "newer"])(
  "invalidates only the rejected allowance when the cache holds %s",
  async (cached) => {
    const chat = mount();
    await act(() => chat.current.send("Вопрос"));
    seedChatAuth({ allowanceToken: cached, allowanceExpiresAt: Date.now() + 3_600_000 });
    act(() =>
      vi
        .mocked(openChatMessageStream)
        .mock.calls[0]?.[2].onError({ code: "allowance_expired", message: "Разрешение истекло." }),
    );
    expect(readStoredAuth().allowanceToken).toBe(cached === "allowance" ? null : "newer");
  },
);

it("shows the signed-in account while browser verification is pending and after it fails", async () => {
  const account = { id: 4, name: "Читатель" };
  vi.mocked(loginViaTelegram).mockResolvedValueOnce({ tier: "default", user: account });
  const pending = Promise.withResolvers<typeof allowance>();
  vi.mocked(ensureChatAllowance).mockReturnValueOnce(pending.promise);
  const chat = mount();
  act(() => {
    chat.current.toggle();
  });
  await waitFor(() => {
    expect(chat.current.isLoginBusy).toBe(false);
  });
  let login: Promise<void> | undefined;
  await act(async () => {
    login = chat.current.login();
    await Promise.resolve();
  });
  expect(chat.current.user).toEqual(account);
  expect(chat.current.checkingLogin).toBe(true);
  expect(chat.current.isLoginBusy).toBe(true);
  // A question sent meanwhile does not end the check: the login controls stay busy until it settles.
  act(() => {
    void chat.current.send("Вопрос");
  });
  expect(chat.current.checkingLogin).toBe(true);
  expect(chat.current.isLoginBusy).toBe(true);
  await act(async () => {
    pending.reject(new Error("cancelled"));
    await login;
  });
  expect(chat.current.user).toEqual(account);
  expect(chat.current.checkingLogin).toBe(false);
  expect(chat.current.verificationError).toContain("cancelled");
  expect(chat.current.isLoginBusy).toBe(false);
});

it("states the stored session with every question and renews the allowance when the server rejects it", async () => {
  const account = { id: 4, name: "Читатель" };
  seedChatAuth({
    allowanceExpiresAt: Date.now() + 120_000,
    allowanceToken: allowance.allowanceToken,
    browserToken: "browser",
    sessionToken: "expired",
    tier: "student",
    user: account,
  });
  vi.mocked(ensureChatAllowance)
    .mockResolvedValueOnce({ ...allowance, tier: "student", user: account })
    .mockResolvedValueOnce({
      ...allowance,
      allowanceToken: "renewed",
      tier: "student",
      user: account,
    });
  const chat = mount();
  act(() => {
    chat.current.toggle();
  });
  await waitFor(() => {
    expect(chat.current.isThreadLoading).toBe(false);
  });
  await act(() => chat.current.send("Вопрос"));
  expect(openChatMessageStream).toHaveBeenCalledExactlyOnceWith(
    "https://example.test",
    expect.objectContaining({
      allowanceToken: "allowance",
      sessionToken: "expired",
      text: "Вопрос",
    }),
    expect.anything(),
  );
  expect(chat.current.user).toEqual(account);
  const message = "Сессия истекла. Отправь вопрос еще раз как гость или войди заново.";
  act(() => {
    vi.mocked(openChatMessageStream).mock.calls[0]?.[2].onError({
      code: "session_expired",
      message,
    });
  });
  // The failed question stays on screen with the server's reason; the allowance alone is dropped,
  // so the next question makes the server settle the session as it does for the history loader.
  await waitFor(() => {
    expect(readStoredAuth()).toMatchObject({
      allowanceExpiresAt: 0,
      allowanceToken: null,
      browserToken: "browser",
      sessionToken: "expired",
      tier: "student",
      user: account,
    });
  });
  expect(chat.current.isStreaming).toBe(false);
  expect(chat.current.messages.at(-1)).toMatchObject({
    role: "assistant",
    status: "error",
    errorMessage: message,
  });
  await act(() => chat.current.send("Вопрос"));
  expect(ensureChatAllowance).toHaveBeenCalledTimes(2);
  // The renewed allowance, not the rejected one, and the same session.
  expect(vi.mocked(openChatMessageStream).mock.calls.at(-1)?.[1]).toMatchObject({
    allowanceToken: "renewed",
    sessionToken: "expired",
  });
});

it("sends a guest's question with an explicit null session", async () => {
  seedChatAuth({ browserToken: "browser" });
  const chat = mount();
  act(() => {
    chat.current.toggle();
  });
  await waitFor(() => {
    expect(chat.current.isThreadLoading).toBe(false);
  });
  await act(() => chat.current.send("Вопрос"));
  expect(vi.mocked(openChatMessageStream).mock.calls[0]?.[1]).toMatchObject({
    sessionToken: null,
    text: "Вопрос",
  });
});

it("retries the unsent question after a rate limit with only retryAfterSec", async () => {
  vi.useFakeTimers();
  try {
    const chat = mount();
    await act(() => chat.current.send("Первый"));
    act(() => {
      chat.current.setDraft("Следующий");
      vi.mocked(openChatMessageStream).mock.calls[0]?.[2].onError({
        code: "rate_limited",
        message: "Подожди",
        block: { code: "rate_limited", retryAfterSec: 2 },
      });
    });
    expect(chat.current.block?.code).toBe("rate_limited");
    const unsent = chat.current.messages[0];
    if (unsent === undefined) {
      throw new Error("Expected an unsent question");
    }
    await act(() => vi.advanceTimersByTimeAsync(2001));
    expect(chat.current.block).toBeNull();
    await act(() => chat.current.retryMessage(unsent.id));
    expect(vi.mocked(openChatMessageStream).mock.calls.at(-1)?.[1].text).toBe("Первый");
    expect(chat.current.draft).toBe("Следующий");
  } finally {
    vi.useRealTimers();
  }
});

it("keeps a failed answer on screen while its retry waits for the server, then starts it on meta", async () => {
  const chat = mount();
  await act(() => chat.current.send("Q"));
  const first = vi.mocked(openChatMessageStream).mock.calls[0]?.[2];
  act(() => {
    first?.onMeta({
      assistantMessageId: "a",
      userMessageId: "u",
      runId: "r",
      threadId: "t",
      threadTitle: "title",
      degraded: { active: false },
    });
  });
  act(() => {
    first?.onError({ code: "storage_unavailable", message: "Хранилище недоступно." });
  });
  const failed = chat.current.messages.at(-1);
  expect(failed?.status).toBe("error");
  await act(() => chat.current.retryMessage("a"));
  // No flash of the running state between the click and the server's answer.
  expect(chat.current.messages.at(-1)).toMatchObject({
    status: "error",
    errorMessage: "Хранилище недоступно.",
  });
  expect(chat.current.isStreaming).toBe(true);
  const retry = vi.mocked(openChatMessageStream).mock.calls.at(-1)?.[2];
  act(() => {
    retry?.onMeta({
      assistantMessageId: "a",
      userMessageId: "u",
      runId: "r2",
      threadId: "t",
      threadTitle: "title",
      degraded: { active: false },
    });
  });
  expect(chat.current.messages.at(-1)).toMatchObject({
    status: "running",
    errorMessage: null,
    contentTex: "",
  });
});

it("discards a former account's verification after another tab switches accounts", async () => {
  const first = { sessionToken: "one", tier: "student", user: { id: 1, name: "One" } } as const;
  const second = { sessionToken: "two", tier: "extended", user: { id: 2, name: "Two" } } as const;
  vi.mocked(loginViaTelegram).mockImplementationOnce(() => {
    seedChatAuth(first);
    return Promise.resolve(first);
  });
  const verification = Promise.withResolvers<typeof allowance>();
  vi.mocked(ensureChatAllowance).mockReturnValueOnce(verification.promise);
  const chat = mount();
  act(() => {
    chat.current.toggle();
  });
  await waitFor(() => {
    expect(chat.current.isLoginBusy).toBe(false);
  });
  let login: Promise<void> | undefined;
  await act(async () => {
    login = chat.current.login();
    await Promise.resolve();
  });
  expect(chat.current.checkingLogin).toBe(true);
  act(() => {
    seedChatAuth(second);
    globalThis.dispatchEvent(new StorageEvent("storage", { key: "hse_chat_auth" }));
  });
  expect(chat.current.user).toEqual(second.user);
  await act(async () => {
    verification.reject(new Error("Chat session changed"));
    await login;
  });
  expect(chat.current.verificationError).toBeNull();
  expect(chat.current.isLoginBusy).toBe(false);
});

it("does not send an old draft using credentials another tab already replaced", async () => {
  seedChatAuth({ sessionToken: "one", user: { id: 1, name: "One" }, tier: "student" });
  const chat = mount();
  act(() => {
    chat.current.setDraft("Private question");
  });
  seedChatAuth({ sessionToken: "two", user: { id: 2, name: "Two" }, tier: "extended" });
  await act(() => chat.current.send());
  expect(ensureChatAllowance).not.toHaveBeenCalled();
  expect(openChatMessageStream).not.toHaveBeenCalled();
});

it("can finish a stream after the same account renews its session", async () => {
  const user = { id: 4, name: "Reader" };
  seedChatAuth({ sessionToken: "first", user, tier: "student" });
  vi.mocked(ensureChatAllowance).mockResolvedValue({ ...allowance, user, tier: "student" });
  const chat = mount();
  await act(() => chat.current.send("First"));
  const callbacks = vi.mocked(openChatMessageStream).mock.calls[0]?.[2];
  act(() => {
    seedChatAuth({ sessionToken: "renewed" });
    globalThis.dispatchEvent(new StorageEvent("storage", { key: "hse_chat_auth" }));
    callbacks?.onDone({
      runId: "r",
      text: "Answer",
      status: "done",
      steps: [],
      block: null,
      degraded: { active: false },
    });
  });
  expect(chat.current.messages.at(-1)?.contentTex).toBe("Answer");
  expect(chat.current.isStreaming).toBe(false);
  await act(() => chat.current.send("Second"));
  expect(openChatMessageStream).toHaveBeenCalledTimes(2);
});

it("keeps the pending retry, typed draft and quote with their original thread", async () => {
  seedChatAuth({ browserToken: "browser" });
  vi.mocked(fetchChatThread).mockImplementation((id) => Promise.resolve(thread(id ?? "empty")));
  const chat = mount();
  await act(async () => {
    chat.current.toggle();
    await Promise.resolve();
  });
  await act(async () => {
    chat.current.selectThread("a");
    await Promise.resolve();
  });
  await act(() => chat.current.send("Вопрос в A"));
  refuseLatestSend({ code: "auth_required" });
  const pendingId = chat.current.messages[0]?.id ?? "";
  const quote = { label: "Ответ", messageId: "a1", tex: "Фрагмент ответа A" };
  act(() => {
    chat.current.clearBlock();
    chat.current.openWithQuote(quote);
    chat.current.setDraft("Черновик A");
  });
  await act(async () => {
    chat.current.selectThread("b");
    await Promise.resolve();
  });
  expect(chat.current.draft).toBe("");
  expect(chat.current.quote).toBeNull();
  expect(chat.current.messages).toHaveLength(0);
  await act(() => chat.current.retryMessage(pendingId));
  expect(openChatMessageStream).toHaveBeenCalledOnce();
  await act(async () => {
    chat.current.selectThread("a");
    await Promise.resolve();
  });
  expect(chat.current.draft).toBe("Черновик A");
  expect(chat.current.quote).toEqual(quote);
  expect(chat.current.messages.map((msg) => msg.id)).toEqual([pendingId]);
});

it("keeps a late rejection on the original page and restores its retry on return", async () => {
  const view = renderHook(() => ({ chat: useChat(), go: useNavigate() }), {
    wrapper: ({ children }: { readonly children: ReactNode }) => (
      <MemoryRouter initialEntries={["/algebra/a"]}>
        <ChatProvider>{children}</ChatProvider>
      </MemoryRouter>
    ),
  }).result;
  act(() => {
    view.current.chat.toggle();
  });
  await act(() => view.current.chat.send("Вопрос к A"));
  await act(() => view.current.go("/algebra/b"));
  act(() =>
    vi.mocked(openChatMessageStream).mock.calls[0]?.[2].onError({
      code: "rate_limited",
      message: "Подожди",
      block: { code: "rate_limited", retryAfterSec: 1 },
    }),
  );
  expect(view.current.chat.messages).toHaveLength(0);
  await act(() => view.current.go("/algebra/a"));
  expect(view.current.chat.messages[0]).toMatchObject({
    contentTex: "Вопрос к A",
    status: "error",
  });
});

it("shows a retryable Telegram error after a failed exchange and clears it on cancellation", async () => {
  const user = { id: 7, name: "Старый аккаунт" };
  seedChatAuth({ sessionToken: "old", tier: "default", user });
  const chat = mount();
  await act(async () => {
    chat.current.toggle();
    await Promise.resolve();
  });
  vi.mocked(loginViaTelegram).mockRejectedValueOnce(new Error("exchange unavailable"));
  await act(() => chat.current.switchAccount());
  expect(chat.current.loginError).toContain("exchange unavailable");
  expect(chat.current.user).toEqual(user);
  vi.mocked(loginViaTelegram).mockRejectedValueOnce(new TelegramLoginCancelled());
  await act(() => chat.current.switchAccount());
  expect(chat.current.loginError).toBeNull();
  expect(chat.current.user).toEqual(user);
});

/** The allowance the page already holds, as the real `ensureChatAllowance` answers from storage. */
const cachedAccess = (): ChatAccess => {
  const auth = readStoredAuth();
  return {
    allowanceExpiresAt: auth.allowanceExpiresAt,
    allowanceToken: auth.allowanceToken ?? "",
    browserToken: auth.browserToken ?? "",
    maxQuestionChars: auth.maxQuestionChars,
    tier: auth.tier,
    user: auth.user,
  };
};

it("sends a question over the cached limit, and the refusal corrects the limit while the same allowance stands", async () => {
  // The page opened under a limit of 100; the policy was lowered while its allowance stands.
  seedChatAuth({
    allowanceExpiresAt: Date.now() + 300_000,
    allowanceToken: "allowance",
    browserToken: "browser",
    maxQuestionChars: 100,
  });
  vi.mocked(ensureChatAllowance).mockImplementation(() => Promise.resolve(cachedAccess()));
  const question = "ы".repeat(20);
  const chat = mount();
  act(() => {
    chat.current.toggle();
  });
  await waitFor(() => {
    expect(chat.current.isThreadLoading).toBe(false);
  });
  expect(chat.current.maxQuestionChars).toBe(100);
  await act(() => chat.current.send(question));
  // Not held back by the page: the server checks the policy in force.
  expect(vi.mocked(openChatMessageStream).mock.calls[0]?.[1]).toMatchObject({
    allowanceToken: "allowance",
    text: question,
  });
  const message = "Сократи вопрос до 10 символов.";
  act(() => {
    vi.mocked(openChatMessageStream).mock.calls[0]?.[2].onError({
      code: "question_too_long",
      message,
      maxQuestionChars: 10,
    });
  });
  expect(chat.current.maxQuestionChars).toBe(10);
  expect(chat.current.draft).toBe(question);
  // The corrected number outlives the page, and the allowance stands: it is not renewed for it.
  expect(readStoredAuth()).toMatchObject({ allowanceToken: "allowance", maxQuestionChars: 10 });
  const shorter = "ы".repeat(12);
  await act(() => chat.current.send(shorter));
  expect(vi.mocked(openChatMessageStream).mock.calls.at(-1)?.[1]).toMatchObject({
    allowanceToken: "allowance",
    text: shorter,
  });
  expect(chat.current.maxQuestionChars).toBe(10);
});

it("restores the draft and quote after the server returns HTTP 413", async () => {
  const { openChatMessageStream: openRealStream } = await vi.importActual<{
    readonly openChatMessageStream: typeof openChatMessageStream;
  }>("#web/api/chat/stream.ts");
  vi.mocked(openChatMessageStream).mockImplementationOnce(openRealStream);
  const response = Promise.withResolvers<Response>();
  const post = vi.fn<typeof fetch>().mockReturnValueOnce(response.promise);
  vi.stubGlobal("fetch", post);
  const question = "ы".repeat(21_500);
  const quote = { label: "Определение", tex: "Фрагмент" };
  const chat = mount();
  act(() => {
    chat.current.openWithQuote(quote);
    chat.current.setDraft(question);
  });
  await act(() => chat.current.send());
  expect(post).toHaveBeenCalledOnce();
  expect(chat.current.draft).toBe("");
  expect(chat.current.quote).toBeNull();

  await act(async () => {
    response.resolve(
      Response.json(
        {
          type: "error",
          code: "payload_too_large",
          message: "Сообщение превышает допустимый размер.",
        },
        { status: 413 },
      ),
    );
    await response.promise;
  });
  expect(chat.current.isStreaming).toBe(false);
  expect(chat.current.draft).toHaveLength(question.length);
  expect(chat.current.draft).toBe(question);
  expect(chat.current.quote).toEqual(quote);
});

it("sends a question over a stale low limit: a raised limit is the server's to apply", async () => {
  // The page opened under a limit of 10; the policy was raised while its allowance stands.
  seedChatAuth({
    allowanceExpiresAt: Date.now() + 300_000,
    allowanceToken: "allowance",
    browserToken: "browser",
    maxQuestionChars: 10,
  });
  vi.mocked(ensureChatAllowance).mockImplementation(() => Promise.resolve(cachedAccess()));
  const question = "ы".repeat(20);
  const chat = mount();
  act(() => {
    chat.current.toggle();
  });
  await waitFor(() => {
    expect(chat.current.isThreadLoading).toBe(false);
  });
  await act(() => chat.current.send(question));
  expect(openChatMessageStream).toHaveBeenCalledOnce();
  expect(vi.mocked(openChatMessageStream).mock.calls[0]?.[1]).toMatchObject({
    allowanceToken: "allowance",
    text: question,
  });
  // The page learns the new number only with its next allowance; until then the hint is stale.
  expect(chat.current.maxQuestionChars).toBe(10);
});

it.each(["close", "toggle"] as const)(
  "continues browser verification when the panel closes via %s",
  async (method) => {
    const deferred = Promise.withResolvers<typeof allowance>();
    vi.mocked(ensureChatAllowance).mockReturnValueOnce(deferred.promise);
    const chat = mount();
    act(() => {
      chat.current.toggle();
    });
    let sending: Promise<void> | undefined;
    act(() => {
      sending = chat.current.send("Вопрос");
    });
    act(() => {
      chat.current[method]();
    });
    expect(cancelActiveTurnstile).not.toHaveBeenCalled();
    expect(chat.current.isOpen).toBe(false);
    await act(async () => {
      deferred.resolve(allowance);
      await sending;
    });
    expect(openChatMessageStream).toHaveBeenCalledOnce();
  },
);

it.each(["", "Следующий вопрос"])(
  "keeps only one editable copy after a stale material quote is rejected: %s",
  async (newDraft) => {
    const chat = mount();
    const quote = { blockId: "old", label: "Определение", tex: "Старая формулировка" };
    act(() => {
      chat.current.openWithQuote(quote);
    });
    await act(() => chat.current.send("Почему так?"));
    act(() => {
      chat.current.setDraft(newDraft);
      vi.mocked(openChatMessageStream).mock.calls[0]?.[2].onError({
        code: "invalid_quote",
        message: "Выдели фрагмент заново.",
      });
    });
    expect(chat.current.draft).toBe(newDraft === "" ? "Почему так?" : newDraft);
    expect(chat.current.quote).toBeNull();
    expect(chat.current.draftError).toBe("Выдели фрагмент заново.");
    expect(chat.current.messages.filter((m) => m.contentTex === "Почему так?")).toHaveLength(
      newDraft === "" ? 0 : 1,
    );
  },
);

it("lets the reader edit the rejected question after sending their newer draft and receiving a real thread ID", async () => {
  const chat = mount();
  act(() => {
    chat.current.openWithQuote({ tex: "Устарело", label: "Лекция" });
  });
  await act(() => chat.current.send("Первоначальный вопрос"));
  act(() => {
    chat.current.setDraft("Следующий вопрос");
    vi.mocked(openChatMessageStream).mock.calls[0]?.[2].onError({
      code: "invalid_quote",
      message: "Выдели фрагмент заново.",
    });
  });
  const pending = chat.current.messages.at(-1)?.id ?? "";
  await act(() => chat.current.send());
  const second = vi.mocked(openChatMessageStream).mock.calls[1]?.[2];
  act(() => {
    second?.onMeta({
      runId: "r",
      threadId: "t",
      userMessageId: "u",
      assistantMessageId: "a",
      threadTitle: "Тема",
      degraded: { active: false },
    });
    second?.onDone({
      runId: "r",
      status: "done",
      text: "Ответ",
      block: null,
      steps: [],
      degraded: { active: false },
    });
  });
  await act(() => chat.current.retryMessage(pending));
  expect(chat.current.draft).toBe("Первоначальный вопрос");
  expect(
    chat.current.messages.filter((message) => message.contentTex === "Первоначальный вопрос"),
  ).toHaveLength(0);
});

it("keeps the issued limit until the next allowance and preserves a rejected draft", async () => {
  seedChatAuth({
    allowanceToken: "allowance",
    allowanceExpiresAt: Date.now() + 300_000,
    maxQuestionChars: 4000,
  });
  vi.mocked(ensureChatAllowance).mockResolvedValueOnce({ ...allowance, maxQuestionChars: 4000 });
  const chat = mount();
  await act(() => chat.current.send("Длинный вопрос"));
  act(() => {
    vi.mocked(openChatMessageStream).mock.calls[0]?.[2].onError({
      code: "question_too_long",
      message: "Сократи вопрос.",
    });
  });
  expect(chat.current.draft).toBe("Длинный вопрос");
  expect(chat.current.maxQuestionChars).toBe(4000);
  expect(readStoredAuth()).toMatchObject({ allowanceToken: "allowance", maxQuestionChars: 4000 });

  vi.mocked(ensureChatAllowance).mockResolvedValueOnce({ ...allowance, maxQuestionChars: 9 });
  await act(() => chat.current.send());
  expect(chat.current.maxQuestionChars).toBe(9);
  // Over the new limit as the page knows it, the question still goes out: the server decides.
  expect(openChatMessageStream).toHaveBeenCalledTimes(2);
  expect(vi.mocked(openChatMessageStream).mock.calls.at(-1)?.[1]).toMatchObject({
    text: "Длинный вопрос",
  });
});

it("regenerates a saved answer even when the original question exceeds today's input limit", async () => {
  seedChatAuth({ browserToken: "browser" });
  const page = { course: "", docId: "" };
  const original = makeUserMsg("Вопрос из старого чата", null, page);
  const answer = {
    ...makeAssistantMsg(page),
    status: "done" as const,
    runId: "saved-run",
    id: "saved-answer",
  };
  vi.mocked(fetchChatThread).mockResolvedValue(thread("old", [original, answer]));
  vi.mocked(ensureChatAllowance).mockResolvedValueOnce({ ...allowance, maxQuestionChars: 9 });
  const chat = mount();
  await act(async () => {
    chat.current.toggle();
    await Promise.resolve();
  });
  await act(async () => {
    chat.current.selectThread("old");
    await Promise.resolve();
  });
  await act(() => chat.current.retryMessage("saved-answer"));
  expect(vi.mocked(openChatMessageStream).mock.calls[0]?.[1]).toMatchObject({
    threadId: "old",
    retryAssistantMessageId: "saved-answer",
  });
});

it("continues an open stream while the panel is closed and sends a stop only on request", async () => {
  const chat = mount();
  act(() => {
    chat.current.toggle();
  });
  await act(() => chat.current.send("Вопрос"));
  const stream = vi.mocked(openChatMessageStream);
  const connection = stream.mock.results[0]?.value as ActiveChatStream | undefined;
  act(() => {
    chat.current.close();
    stream.mock.calls[0]?.[2].onDelta("Ответ в фоне");
  });
  expect(chat.current.messages.at(-1)?.contentTex).toBe("Ответ в фоне");
  expect(connection?.disconnect).not.toHaveBeenCalled();
  expect(connection?.stop).not.toHaveBeenCalled();
  act(() => {
    chat.current.toggle();
  });
  act(() => {
    chat.current.stop();
  });
  expect(connection?.stop).toHaveBeenCalledOnce();
});

const withHistory = (id: string, messages: readonly ChatMessage[] = []): ThreadResponse => ({
  ...thread(id, messages),
  threads: [
    { id: "algebra", title: "Алгебра", updatedAt: 2 },
    { id: "calculus", title: "Матанализ", updatedAt: 1 },
  ],
});
const openAlgebra = async () => {
  seedChatAuth({ browserToken: "browser" });
  vi.mocked(fetchChatThread)
    .mockResolvedValueOnce(noHistory)
    .mockResolvedValueOnce(
      withHistory("algebra", [makeUserMsg("Про группы", null, { course: "", docId: "" })]),
    );
  const chat = mount();
  await act(async () => {
    chat.current.toggle();
    await Promise.resolve();
  });
  await act(async () => {
    chat.current.selectThread("algebra");
    await Promise.resolve();
  });
  expect(chat.current.activeThreadId).toBe("algebra");
  return chat;
};
const selectCalculus = async (chat: ReturnType<typeof mount>) => {
  await act(async () => {
    chat.current.selectThread("calculus");
    await Promise.resolve();
  });
};
const failToOpenCalculus = async (chat: ReturnType<typeof mount>) => {
  vi.mocked(fetchChatThread).mockRejectedValueOnce(new Error("offline"));
  await selectCalculus(chat);
};

describe("opening a thread from history", () => {
  it("switches at once and shows the thread as loading until it arrives", async () => {
    const chat = await openAlgebra();
    const slow = Promise.withResolvers<ThreadResponse>();
    vi.mocked(fetchChatThread).mockReturnValueOnce(slow.promise);
    act(() => {
      chat.current.selectThread("calculus");
    });
    expect(chat.current.activeThreadId).toBe("calculus");
    expect(chat.current.isThreadLoading).toBe(true);
    expect(chat.current.messages).toHaveLength(0);
    await act(async () => {
      slow.resolve(
        withHistory("calculus", [makeUserMsg("Про пределы", null, { course: "", docId: "" })]),
      );
      await Promise.resolve();
    });
    expect(chat.current.isThreadLoading).toBe(false);
    expect(chat.current.messages).toHaveLength(1);
  });

  it("shows a failed thread as such: no messages, nothing to send into, the old thread left", async () => {
    const chat = await openAlgebra();
    await failToOpenCalculus(chat);
    expect(chat.current.isThreadFailed).toBe(true);
    expect(chat.current.isThreadLoading).toBe(false);
    expect(chat.current.activeThreadId).toBe("calculus");
    expect(chat.current.messages).toHaveLength(0);
    await act(() => chat.current.send("Еще вопрос"));
    expect(openChatMessageStream).not.toHaveBeenCalled();
  });

  it("loads the same thread again on retry and sends the next message into it", async () => {
    const chat = await openAlgebra();
    await failToOpenCalculus(chat);
    vi.mocked(fetchChatThread).mockResolvedValueOnce(withHistory("calculus"));
    await act(async () => {
      chat.current.retryThread();
      await Promise.resolve();
    });
    expect(fetchChatThread).toHaveBeenLastCalledWith("calculus");
    expect(chat.current.isThreadFailed).toBe(false);
    expect(chat.current.activeThreadId).toBe("calculus");
    await act(() => chat.current.send("Про пределы"));
    expect(vi.mocked(openChatMessageStream).mock.calls[0]?.[1]).toMatchObject({
      threadId: "calculus",
    });
  });

  it("can open another thread from history while one has failed", async () => {
    const chat = await openAlgebra();
    await failToOpenCalculus(chat);
    vi.mocked(fetchChatThread).mockResolvedValueOnce(withHistory("algebra"));
    await act(async () => {
      chat.current.selectThread("algebra");
      await Promise.resolve();
    });
    expect(chat.current.isThreadFailed).toBe(false);
    expect(chat.current.activeThreadId).toBe("algebra");
  });

  it("moves the draft and quote of the thread on screen into the new chat", async () => {
    const chat = await openAlgebra();
    const quote = { blockId: "def-1", label: "Определение 1.1", tex: "Фрагмент" };
    act(() => {
      chat.current.openWithQuote(quote);
      chat.current.setDraft("Черновик");
    });
    act(() => {
      chat.current.newChat();
    });
    expect(chat.current.activeThreadId).toBeNull();
    expect(chat.current.draft).toBe("Черновик");
    expect(chat.current.quote).toEqual(quote);
    vi.mocked(fetchChatThread).mockResolvedValueOnce(
      withHistory("algebra", [makeUserMsg("Про группы", null, { course: "", docId: "" })]),
    );
    await act(async () => {
      chat.current.selectThread("algebra");
      await Promise.resolve();
    });
    expect(chat.current.activeThreadId).toBe("algebra");
    expect(chat.current.draft).toBe("");
    expect(chat.current.quote).toBeNull();
  });

  it("starts a new chat out of a failed thread, and a superseded load is not a failure", async () => {
    const chat = await openAlgebra();
    await failToOpenCalculus(chat);
    act(() => {
      chat.current.newChat();
    });
    expect(chat.current.isThreadFailed).toBe(false);
    expect(chat.current.activeThreadId).toBeNull();
    const slow = Promise.withResolvers<ThreadResponse>();
    vi.mocked(fetchChatThread).mockReturnValueOnce(slow.promise);
    act(() => {
      chat.current.selectThread("calculus");
    });
    act(() => {
      chat.current.newChat();
    });
    await act(async () => {
      slow.reject(new Error("offline"));
      await Promise.resolve();
    });
    expect(chat.current.isThreadFailed).toBe(false);
  });

  it("does not take a stream of the thread left over into the new one, and the run is back on return", async () => {
    const chat = await openAlgebra();
    vi.mocked(ensureChatAllowance).mockResolvedValueOnce({ ...allowance });
    await act(() => chat.current.send("Вопрос"));
    const callbacks = vi.mocked(openChatMessageStream).mock.calls[0]?.[2];
    act(() => {
      callbacks?.onMeta({
        assistantMessageId: "a",
        userMessageId: "u",
        runId: "r",
        threadId: "algebra",
        threadTitle: "Алгебра",
        degraded: { active: false },
      });
      callbacks?.onDelta("часть ответа");
    });
    expect(chat.current.canStop).toBe(true);
    await failToOpenCalculus(chat);
    expect(chat.current.isStreaming).toBe(false);
    expect(chat.current.canStop).toBe(false);
    act(() => callbacks?.onDelta(" и еще"));
    expect(chat.current.messages).toHaveLength(0);
    const running = { ...makeAssistantMsg({ course: "", docId: "" }), id: "a", runId: "r" };
    vi.mocked(fetchChatThread).mockResolvedValueOnce(
      withHistory("algebra", [makeUserMsg("Вопрос", null, { course: "", docId: "" }), running]),
    );
    await act(async () => {
      chat.current.selectThread("algebra");
      await Promise.resolve();
    });
    expect(chat.current.messages.at(-1)).toMatchObject({ runId: "r", status: "running" });
    expect(chat.current.isStreaming).toBe(true);
  });
});

describe("restoring the thread shown earlier in the page load", () => {
  it("shows a failed restore as a failed thread with a retry", async () => {
    await shownEarlier("algebra");
    vi.mocked(fetchChatThread).mockRejectedValueOnce(new Error("offline"));
    const chat = mount();
    await act(async () => {
      chat.current.toggle();
      await Promise.resolve();
    });
    expect(chat.current.isThreadFailed).toBe(true);
    vi.mocked(fetchChatThread).mockResolvedValueOnce(withHistory("algebra"));
    await act(async () => {
      chat.current.retryThread();
      await Promise.resolve();
    });
    expect(chat.current.isThreadFailed).toBe(false);
    expect(chat.current.activeThreadId).toBe("algebra");
  });
});

/**
The account had `id` on screen earlier in this page load, as after the loading shell's chat. The next mount
restores it, and the mocks count from that restore on.
*/
const namedHistory = (requested?: null | string): Promise<ThreadResponse> =>
  Promise.resolve(withHistory(requested ?? "none"));
const shownEarlier = async (id: string) => {
  seedChatAuth({ browserToken: "browser" });
  vi.mocked(fetchChatThread).mockImplementation(namedHistory);
  const earlier = renderHook(() => useChat(), { wrapper: chatWrapper });
  await act(async () => {
    earlier.result.current.toggle();
    await Promise.resolve();
  });
  await act(async () => {
    earlier.result.current.selectThread(id);
    await Promise.resolve();
  });
  earlier.unmount();
  vi.mocked(fetchChatThread).mockClear().mockImplementation(namedHistory);
};
const lastThread = () => shownEarlier("last");

describe("a closed panel opens on a new thread", () => {
  it("for a quote from a selection: not on the thread the page last had", async () => {
    await lastThread();
    const chat = mount();
    const quote = { blockId: "b", label: "Определение", tex: "Фрагмент" };
    await act(async () => {
      chat.current.openWithQuote(quote);
      await Promise.resolve();
    });
    expect(chat.current.isOpen).toBe(true);
    expect(fetchChatThread).toHaveBeenCalledExactlyOnceWith(null);
    expect(chat.current.activeThreadId).toBeNull();
    expect(chat.current.messages).toHaveLength(0);
    expect(chat.current.quote).toEqual(quote);
  });

  it("for a launch from the search: the query is an unsent draft", async () => {
    await lastThread();
    const chat = mount();
    act(() => {
      postChatLaunch("определитель");
    });
    await act(async () => {
      chat.current.toggle();
      await Promise.resolve();
    });
    expect(fetchChatThread).toHaveBeenCalledExactlyOnceWith(null);
    expect(chat.current.activeThreadId).toBeNull();
    expect(chat.current.draft).toBe("определитель");
    expect(openChatMessageStream).not.toHaveBeenCalled();
  });

  it("but an open panel keeps its thread for a selection", async () => {
    await lastThread();
    const chat = mount();
    await act(async () => {
      chat.current.toggle();
      await Promise.resolve();
    });
    expect(chat.current.activeThreadId).toBe("last");
    act(() => {
      chat.current.openWithQuote({ label: "Лекция", tex: "Фрагмент" });
    });
    expect(chat.current.activeThreadId).toBe("last");
    expect(chat.current.quote).toEqual({ label: "Лекция", tex: "Фрагмент" });
  });
});

it.each([false, true])(
  "attaches a source quote to its own page with the panel open=%s",
  async (isOpen) => {
    const view = renderHook(() => ({ chat: useChat(), go: useNavigate() }), {
      wrapper: chatWrapper,
    }).result;
    act(() => {
      view.current.chat.toggle();
      view.current.chat.setDraft("origin");
    });
    globalThis.history.pushState(null, "", "/algebra/source");
    try {
      await act(async () => {
        view.current.chat.closeForSource();
        await view.current.go("/algebra/source");
      });
      act(() => {
        view.current.chat.toggle();
      });
      expect(view.current.chat.draft).toBe("origin");
      act(() => {
        view.current.chat.close();
      });
      act(() => {
        view.current.chat.toggle();
      });
      expect(view.current.chat.draft).toBe("origin");
      if (!isOpen) {
        act(() => {
          view.current.chat.close();
        });
      }
      const quote = { label: "Лекция", tex: "Фрагмент" };
      act(() => {
        view.current.chat.openWithQuote(quote);
      });
      expect(view.current.chat.quote).toEqual(quote);
      await act(() => view.current.chat.send("про источник"));
      expect(vi.mocked(openChatMessageStream).mock.calls.at(-1)?.[1]).toMatchObject({
        quote,
        docId: "source",
      });
    } finally {
      globalThis.history.replaceState(null, "", "/");
    }
  },
);

it("keeps text typed during restore in the selected thread", async () => {
  await lastThread();
  const slow = Promise.withResolvers<ThreadResponse>();
  vi.mocked(fetchChatThread).mockReturnValueOnce(slow.promise);
  const chat = mount();
  await act(async () => {
    chat.current.toggle();
    await Promise.resolve();
  });
  act(() => {
    chat.current.setDraft("beginning");
  });
  await act(async () => {
    slow.resolve(thread("last"));
    await Promise.resolve();
  });
  expect(chat.current.activeThreadId).toBe("last");
  expect(chat.current.draft).toBe("beginning");
});

it("retries the failed selected history when connectivity returns", async () => {
  const chat = await openAlgebra();
  await failToOpenCalculus(chat);
  vi.mocked(fetchChatThread).mockResolvedValueOnce(withHistory("calculus"));
  await act(async () => {
    globalThis.dispatchEvent(new Event("online"));
    await Promise.resolve();
  });
  expect(chat.current.isThreadFailed).toBe(false);
  expect(fetchChatThread).toHaveBeenLastCalledWith("calculus");
});

it("ignores the old selection after search starts a fresh draft", async () => {
  const chat = await openAlgebra();
  const slow = Promise.withResolvers<ThreadResponse>();
  vi.mocked(fetchChatThread).mockReturnValueOnce(slow.promise);
  act(() => {
    chat.current.selectThread("calculus");
  });
  act(() => {
    postChatLaunch("new question");
  });
  await act(async () => {
    slow.resolve(withHistory("calculus"));
    await Promise.resolve();
  });
  expect(chat.current.activeThreadId).toBeNull();
  expect(chat.current.draft).toBe("new question");
});

it("ignores an earlier message page after search opens a new chat", async () => {
  const chat = await openAlgebra();
  const old = thread("calculus").thread;
  if (old === null) {
    throw new Error("Missing test thread");
  }
  vi.mocked(fetchChatThread).mockResolvedValueOnce({
    ...withHistory("calculus"),
    thread: { ...old, beforeSeq: 5 },
  });
  await selectCalculus(chat);
  const slow = Promise.withResolvers<ThreadResponse>();
  vi.mocked(fetchChatThread).mockReturnValueOnce(slow.promise);
  act(() => {
    void chat.current.loadEarlier();
  });
  act(() => {
    postChatLaunch("new question");
  });
  await act(async () => {
    slow.resolve(thread("calculus", [makeUserMsg("old", null, { course: "", docId: "" })]));
    await Promise.resolve();
  });
  expect(chat.current.messages).toHaveLength(0);
  expect(chat.current.activeThreadId).toBeNull();
});

it("retries an unavailable run status without loading over the partial answer", async () => {
  vi.useFakeTimers();
  await lastThread();
  const partial = {
    ...makeAssistantMsg({ course: "", docId: "" }),
    contentTex: "часть",
    runId: "r",
  };
  vi.mocked(fetchChatThread).mockResolvedValueOnce(thread("last", [partial]));
  vi.mocked(fetchChatRunStatus).mockResolvedValue(null);
  const chat = mount();
  await act(async () => {
    chat.current.toggle();
    await Promise.resolve();
  });
  await act(() => vi.advanceTimersToNextTimerAsync());
  expect(fetchChatThread).toHaveBeenCalledTimes(1);
  expect(chat.current.messages[0]?.contentTex).toBe("часть");
});

it("refreshes the saved thread when the restored run is no longer available", async () => {
  vi.useFakeTimers();
  await lastThread();
  const partial = {
    ...makeAssistantMsg({ course: "", docId: "" }),
    contentTex: "часть",
    runId: "r",
  };
  vi.mocked(fetchChatThread)
    .mockResolvedValueOnce(thread("last", [partial]))
    .mockResolvedValueOnce(thread("last", [{ ...partial, status: "done", contentTex: "готово" }]));
  vi.mocked(fetchChatRunStatus).mockResolvedValue("refresh-history");
  const chat = mount();
  await act(async () => {
    chat.current.toggle();
    await Promise.resolve();
  });
  await act(() => vi.advanceTimersToNextTimerAsync());
  expect(fetchChatThread).toHaveBeenCalledTimes(2);
  expect(chat.current.messages[0]?.contentTex).toBe("готово");
});

it("preserves an admission block when the same account signs in again", async () => {
  const user = { id: 1, name: "One" };
  const signedIn = { ...allowance, tier: "student" as const, user };
  seedChatAuth({ user, sessionToken: "old", tier: "student" });
  vi.mocked(ensureChatAllowance).mockResolvedValue(signedIn);
  const chat = mount();
  act(() => {
    chat.current.toggle();
  });
  await act(() => chat.current.send("Question"));
  refuseLatestSend({ code: "rate_limited", retryAfterSec: 60 });

  mockLogin(signedIn);
  await act(() => chat.current.switchAccount());
  expect(loginViaTelegram).toHaveBeenCalledOnce();
  expect(chat.current.block).toEqual({ code: "rate_limited", retryAfterSec: 60 });
  expect(openChatMessageStream).toHaveBeenCalledOnce();
});

it("clears a tier-specific block when the same account receives a new tier", async () => {
  const user = { id: 1, name: "One" };
  seedChatAuth({ user, sessionToken: "s", tier: "student" });
  vi.mocked(ensureChatAllowance).mockResolvedValueOnce({
    ...allowance,
    tier: "student",
    user,
  });
  const chat = mount();
  await act(() => chat.current.send("Question"));
  refuseLatestSend({ code: "tier_quota_exceeded" });
  expect(chat.current.block?.code).toBe("tier_quota_exceeded");
  act(() => {
    chat.current.setDraft("new draft");
    seedChatAuth({ tier: "extended" });
    globalThis.dispatchEvent(new StorageEvent("storage", { key: "hse_chat_auth" }));
  });
  expect(chat.current.block).toBeNull();
  expect(chat.current.draft).toBe("new draft");
});

it.each([
  new Event("hse-chat-session-expired"),
  new StorageEvent("storage", { key: "hse_chat_auth" }),
  null,
])("returns the interrupted question to its owner after account expiry via %j", async (event) => {
  const user = { id: 1, name: "One" };
  seedChatAuth({ user, sessionToken: "expired", tier: "student" });
  vi.mocked(ensureChatAllowance).mockImplementationOnce(() => {
    seedChatAuth({ user: null, sessionToken: null, tier: "guest" });
    if (event !== null) {
      globalThis.dispatchEvent(event);
    }
    return Promise.reject(new Error("Chat session changed"));
  });
  const chat = mount();
  await act(async () => {
    chat.current.toggle();
    await Promise.resolve();
  });
  await act(() => chat.current.send("private draft"));
  if (event === null) {
    act(() => {
      globalThis.dispatchEvent(new StorageEvent("storage", { key: "hse_chat_auth" }));
    });
  }
  expect(chat.current.user).toBeNull();
  expect(chat.current.draft).toBe("");
  expect(chat.current.draftError).toMatch(/вход|сеанс/i);
  expect(openChatMessageStream).not.toHaveBeenCalled();
  mockLogin({ user, tier: "student" });
  vi.mocked(ensureChatAllowance).mockResolvedValueOnce({ ...allowance, user, tier: "student" });
  await act(() => chat.current.login());
  expect(chat.current.user).toEqual(user);
  expect(chat.current.draft).toBe("private draft");
  expect(openChatMessageStream).not.toHaveBeenCalled();
});

it("restores the original question for editing after a saved retry is too large", async () => {
  const page = { course: "", docId: "" };
  const question = makeUserMsg("original", { label: "лекция", tex: "цитата" }, page);
  const answer = {
    ...makeAssistantMsg(page),
    id: "a",
    status: "done" as const,
    contentTex: "saved",
    runId: "r",
  };
  await lastThread();
  vi.mocked(fetchChatThread).mockResolvedValueOnce(thread("last", [question, answer]));
  const chat = mount();
  await act(async () => {
    chat.current.toggle();
    await Promise.resolve();
  });
  await act(() => chat.current.retryMessage("a"));
  act(() => {
    vi.mocked(openChatMessageStream).mock.calls[0]?.[2].onError({
      code: "context_too_large",
      message: "Сократи вопрос",
    });
  });
  expect(chat.current.draft).toBe("original");
  expect(chat.current.quote).toEqual(question.quote);
  expect(chat.current.messages.at(-1)?.contentTex).toBe("saved");
});

it.each([
  ["Исчез", "Тот же фрагмент", "Тот же фрагмент"],
  ["Тот же **фрагмент** остался", "Тот же фрагмент", "Тот же фрагмент"],
  [
    String.raw`**Итак** \( x+1 \) готово.`,
    String.raw`**Итак** \( x+1 \) готово.`,
    "Итак $x+1$ готово.",
  ],
  [
    String.raw`**Итак \( x+1 \)** готово. Новая концовка.`,
    String.raw`**Итак \( x+1 \)** готово. Первая концовка.`,
    "Итак $x+1$ готово.",
  ],
])(
  "validates the draft quote against the regenerated answer %s",
  async (text, original, selected) => {
    const page = { course: "", docId: "" };
    const question = makeUserMsg("original", null, page);
    const answer = {
      ...makeAssistantMsg(page),
      id: "a",
      status: "done" as const,
      contentTex: original,
      runId: "r",
    };
    await lastThread();
    vi.mocked(fetchChatThread).mockResolvedValueOnce(thread("last", [question, answer]));
    const chat = mount();
    await act(async () => {
      chat.current.toggle();
      await Promise.resolve();
    });
    const quote = { label: "Ответ", messageId: "a", tex: selected };
    act(() => {
      chat.current.openWithQuote(quote);
      chat.current.setDraft("уточнение");
    });
    expect(chat.current.quote).toEqual(quote);
    await act(() => chat.current.retryMessage("a"));
    const events = vi.mocked(openChatMessageStream).mock.calls[0]?.[2];
    act(() => {
      events?.onMeta({
        assistantMessageId: "a",
        userMessageId: "u",
        threadId: "last",
        runId: "r2",
        threadTitle: "Last",
        degraded: { active: false },
      });
      events?.onDone({
        text,
        runId: "r2",
        block: null,
        degraded: { active: false },
        status: "done",
        steps: [],
      });
    });
    expect(chat.current.draft).toBe("уточнение");
    expect(chat.current.quote).toEqual(text === "Исчез" ? null : quote);
    expect(chat.current.draftError !== null).toBe(text === "Исчез");
  },
);

it("keeps an unconfirmed first request out of the confirmed thread and allows its original retry", async () => {
  const chat = mount();
  await act(() => chat.current.send("первая"));
  const first = vi.mocked(openChatMessageStream).mock.calls[0];
  if (first === undefined) {
    throw new Error("Missing first send");
  }
  act(() => {
    first[2].onCloseUnexpected();
  });
  await act(() => chat.current.send("вторая"));
  const second = vi.mocked(openChatMessageStream).mock.calls[1];
  if (second === undefined) {
    throw new Error("Missing second send");
  }
  act(() => {
    second[2].onMeta({
      assistantMessageId: "a",
      userMessageId: "u",
      threadId: "second",
      runId: "r2",
      threadTitle: "Другой",
      degraded: { active: false },
    });
    second[2].onDone({
      text: "ответ",
      runId: "r2",
      block: null,
      degraded: { active: false },
      status: "done",
      steps: [],
    });
  });
  expect(chat.current.messages.map((m) => m.contentTex)).toEqual(["вторая", "ответ"]);
  act(() => {
    chat.current.newChat();
  });
  const recovery = chat.current.messages.find((m) => m.contentTex === "первая");
  expect(recovery).toBeDefined();
  await act(() => chat.current.retryMessage(recovery?.id ?? ""));
  expect(vi.mocked(openChatMessageStream).mock.calls[2]?.[1]).toMatchObject({
    text: "первая",
    threadId: null,
    clientRequestId: first[1].clientRequestId,
  });
});

it("keeps input from the old composer when the first reply assigns the thread", async () => {
  const chat = mount();
  await act(() => chat.current.send("первый вопрос"));
  const calls = vi.mocked(openChatMessageStream).mock.calls;
  const setDraftBeforeThread = chat.current.setDraft;
  act(() => {
    calls.at(-1)?.[2].onMeta({
      assistantMessageId: "a1",
      userMessageId: "u1",
      threadId: "first",
      runId: "r1",
      threadTitle: "Первая беседа",
      degraded: { active: false },
    });
    setDraftBeforeThread("Черновик до перехода");
  });
  expect(chat.current.activeThreadId).toBe("first");
  expect(chat.current.draft).toBe("Черновик до перехода");
  act(() => {
    chat.current.newChat();
  });
  act(() => {
    chat.current.setDraft("Следующий черновик");
  });
  expect(chat.current.activeThreadId).toBeNull();
  expect(chat.current.draft).toBe("Следующий черновик");
});

it("delivers a detached quote refusal to its original draft alone", async () => {
  const chat = await openAlgebra();
  act(() => {
    chat.current.openWithQuote({ messageId: "old", tex: "старая цитата", label: "Ответ" });
  });
  await act(() => chat.current.send("про алгебру"));
  const events = vi.mocked(openChatMessageStream).mock.calls[0]?.[2];
  vi.mocked(fetchChatThread).mockResolvedValueOnce(withHistory("calculus"));
  await selectCalculus(chat);
  act(() => {
    events?.onDetachedRejection?.({ code: "invalid_quote", message: "Выдели фрагмент заново." });
  });
  expect(chat.current.draft).toBe("");
  vi.mocked(fetchChatThread).mockResolvedValueOnce(withHistory("algebra"));
  await act(async () => {
    chat.current.selectThread("algebra");
    await Promise.resolve();
  });
  expect(chat.current.draft).toBe("про алгебру");
  expect(chat.current.quote).toBeNull();
  expect(chat.current.draftError).toBe("Выдели фрагмент заново.");
});

it("still lists saved threads when search supersedes the first history restore", async () => {
  await lastThread();
  const slow = Promise.withResolvers<ThreadResponse>();
  vi.mocked(fetchChatThread).mockReturnValueOnce(slow.promise);
  const chat = mount();
  await act(async () => {
    chat.current.toggle();
    await Promise.resolve();
  });
  act(() => {
    postChatLaunch("new question");
  });
  await act(async () => {
    slow.resolve(withHistory("last"));
    await slow.promise;
  });
  expect(chat.current.activeThreadId).toBeNull();
  expect(chat.current.draft).toBe("new question");
  expect(chat.current.threads.length).toBeGreaterThan(0);
});

const disconnectRequest = async (chat: ReturnType<typeof mount>, text: string) => {
  await act(() => chat.current.send(text));
  const call = vi.mocked(openChatMessageStream).mock.calls.at(-1);
  if (call === undefined) {
    throw new Error("Missing send");
  }
  act(() => {
    call[2].onCloseUnexpected();
  });
  return call[1].clientRequestId;
};

const restoreAlgebra = async (
  chat: ReturnType<typeof mount>,
  messages: readonly ChatMessage[] = [],
) => {
  vi.mocked(fetchChatThread).mockResolvedValueOnce(withHistory("calculus"));
  await selectCalculus(chat);
  vi.mocked(fetchChatThread).mockResolvedValueOnce(withHistory("algebra", messages));
  await act(async () => {
    chat.current.selectThread("algebra");
    await Promise.resolve();
  });
};

it("recovers an existing thread's unconfirmed question after switching away", async () => {
  const chat = await openAlgebra();
  const id = await disconnectRequest(chat, "неподтвержденный вопрос");
  await restoreAlgebra(chat);
  const pending = chat.current.messages.find(
    (message) => message.contentTex === "неподтвержденный вопрос",
  );
  expect(pending?.pendingRequestId).toBe(id);
  await act(() => chat.current.retryMessage(pending?.id ?? ""));
  expect(vi.mocked(openChatMessageStream).mock.calls.at(-1)?.[1]).toMatchObject({
    threadId: "algebra",
    clientRequestId: id,
  });
  expect(
    chat.current.messages.filter((m) => m.contentTex === "неподтвержденный вопрос"),
  ).toHaveLength(1);
});

it("retains a pending request when history contains the same text under a different request ID", async () => {
  const chat = await openAlgebra();
  const id = await disconnectRequest(chat, "тот же текст");
  const saved = {
    ...makeUserMsg("тот же текст", null, { course: "", docId: "" }),
    clientRequestId: "unrelated",
  };
  await restoreAlgebra(chat, [saved]);
  expect(chat.current.messages.map((m) => m.pendingRequestId)).toContain(id);
  await restoreAlgebra(chat, [{ ...saved, clientRequestId: id }]);
  expect(chat.current.messages).toHaveLength(1);
  await restoreAlgebra(chat);
  expect(chat.current.messages).toHaveLength(0);
});

it("removes a definitively invalid quote from an archived retry", async () => {
  const chat = mount();
  act(() => {
    chat.current.openWithQuote({ label: "Старая", tex: "цитата" });
  });
  await disconnectRequest(chat, "вопрос");
  act(() => {
    chat.current.newChat();
  });
  const pending = chat.current.messages[0];
  await act(() => chat.current.retryMessage(pending?.id ?? ""));
  act(() =>
    vi
      .mocked(openChatMessageStream)
      .mock.calls.at(-1)?.[2]
      .onError({ code: "invalid_quote", message: "Выдели цитату заново." }),
  );
  expect(chat.current.draft).toBe("вопрос");
  expect(chat.current.quote).toBeNull();
  expect(chat.current.messages).toHaveLength(0);
});

it("keeps an unrelated unconfirmed question visible during another send and preserves a blocked question during its retry", async () => {
  const chat = mount();
  const id = await disconnectRequest(chat, "первая");
  act(() => {
    chat.current.newChat();
  });
  await act(() => chat.current.send("вторая"));
  expect(chat.current.messages.filter((m) => m.contentTex === "первая")).toHaveLength(1);
  act(() =>
    vi
      .mocked(openChatMessageStream)
      .mock.calls.at(-1)?.[2]
      .onError({ code: "blocked", message: "Пауза", block: { code: "concurrent_run" } }),
  );
  act(() => {
    chat.current.clearBlock();
  });
  const pending = chat.current.messages.find((m) => m.pendingRequestId === id);
  await act(() => chat.current.retryMessage(pending?.id ?? ""));
  expect(chat.current.messages.find((m) => m.contentTex === "вторая")?.status).toBe("error");
  expect(chat.current.messages.filter((m) => m.contentTex === "первая")).toHaveLength(1);
});

it("reconciles an idempotent retry with the saved pair from legacy history at its original position", async () => {
  const chat = await openAlgebra();
  const id = await disconnectRequest(chat, "сохраненный вопрос");
  const page = { course: "", docId: "" };
  const question = { ...makeUserMsg("сохраненный вопрос", null, page), id: "saved-q", runId: "r" };
  const answer = {
    ...makeAssistantMsg(page),
    id: "saved-a",
    runId: "r",
    status: "done" as const,
    contentTex: "сохраненный ответ",
  };
  const later = { ...question, id: "later", contentTex: "следующий вопрос" };
  await restoreAlgebra(chat, [question, answer, later]);
  const pending = chat.current.messages.find((message) => message.pendingRequestId === id);
  await act(() => chat.current.retryMessage(pending?.id ?? ""));
  act(() =>
    vi
      .mocked(openChatMessageStream)
      .mock.calls.at(-1)?.[2]
      .onMeta({
        assistantMessageId: "saved-a",
        userMessageId: "saved-q",
        runId: "r",
        threadId: "algebra",
        threadTitle: "Алгебра",
        degraded: { active: false },
        replayed: true,
      }),
  );
  expect(chat.current.messages.map((message) => message.id)).toEqual([
    "saved-q",
    "saved-a",
    "later",
  ]);
  expect(chat.current.messages[1]?.contentTex).toBe("сохраненный ответ");
});

const openSavedNullRun = async () => {
  const page = { course: "", docId: "" };
  const question = {
    ...makeUserMsg("Сохраненный вопрос", { label: "Лекция", tex: "Старая цитата" }, page),
    id: "saved-q",
    seq: 1,
  };
  const answer = {
    ...makeAssistantMsg(page),
    id: "saved-a",
    seq: 2,
    runId: null,
    status: "done" as const,
    contentTex: "Сохраненный ответ",
  };
  await lastThread();
  vi.mocked(fetchChatThread).mockResolvedValueOnce(thread("last", [question, answer]));
  const chat = mount();
  await act(async () => {
    chat.current.toggle();
    await Promise.resolve();
  });
  return { chat, question, answer };
};

it("retains a saved pair with no run ID after a retry's quote is refused", async () => {
  const { chat, question, answer } = await openSavedNullRun();
  await act(() => chat.current.retryMessage(answer.id));
  act(() =>
    vi
      .mocked(openChatMessageStream)
      .mock.calls.at(-1)?.[2]
      .onError({ code: "invalid_quote", message: "Выдели фрагмент заново." }),
  );
  expect(chat.current.messages).toEqual([question, answer]);
  expect(chat.current.draft).toBe(question.contentTex);
  expect(chat.current.quote).toBeNull();
});

it("removes the local optimistic pair when its unconfirmed retry's quote is refused", async () => {
  const chat = mount();
  act(() => {
    chat.current.openWithQuote({ label: "Лекция", tex: "Старая цитата" });
  });
  await disconnectRequest(chat, "Неподтвержденный вопрос");
  const optimistic = chat.current.messages.at(-1);
  expect(optimistic?.role).toBe("assistant");
  await act(() => chat.current.retryMessage(optimistic?.id ?? ""));
  act(() =>
    vi
      .mocked(openChatMessageStream)
      .mock.calls.at(-1)?.[2]
      .onError({ code: "invalid_quote", message: "Выдели фрагмент заново." }),
  );
  expect(chat.current.messages).toHaveLength(0);
  expect(chat.current.draft).toBe("Неподтвержденный вопрос");
  expect(chat.current.quote).toBeNull();
});

it("retains a saved null-run pair when another send follows its disconnected retry", async () => {
  const { chat, question, answer } = await openSavedNullRun();
  await act(() => chat.current.retryMessage(answer.id));
  const retry = vi.mocked(openChatMessageStream).mock.calls[0];
  if (retry === undefined) {
    throw new Error("Missing retry stream for the saved answer");
  }
  act(() => {
    retry[2].onCloseUnexpected();
  });
  expect(chat.current.messages.at(-1)?.pendingRequestId).toBe(retry[1].clientRequestId);
  await act(() => chat.current.send("Следующий вопрос"));
  expect(chat.current.messages.map((message) => message.id)).toEqual(
    expect.arrayContaining([question.id, answer.id]),
  );
});
