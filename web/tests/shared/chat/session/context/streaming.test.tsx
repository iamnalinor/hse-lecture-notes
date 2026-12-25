import type { ReactNode } from "react";

import { act, renderHook } from "@testing-library/react";
import { MemoryRouter, useNavigate } from "react-router";
import { expect, it, vi } from "vitest";

import { ensureChatAllowance, fetchChatRunStatus, fetchChatThread } from "#web/api/chat/client.ts";
import { type ActiveChatStream, openChatMessageStream } from "#web/api/chat/stream.ts";
import { cancelActiveTurnstile } from "#web/api/chat/widgets.ts";
import { ChatProvider, useChat } from "#web/shared/chat/session/context.tsx";
import { makeAssistantMsg, makeUserMsg } from "#web/shared/chat/stream/helpers.ts";

import { seedChatAuth } from "../../../../support/chat-auth.ts";

const {
  allowance,
  lastThread,
  mockLogin,
  mount,
  openAlgebra,
  restoreAlgebra,
  selectCalculus,
  thread,
  withHistory,
} = await vi.hoisted(async () => await import("../../../../support/chat-session.tsx"));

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
  expect(unsent).toMatchObject({ contentTex: "draft", unsent: { kind: "postponed" } });
  expect(openChatMessageStream).not.toHaveBeenCalled();
  await act(() => chat.current.retryMessage(unsent.id));
  expect(vi.mocked(openChatMessageStream).mock.calls.at(-1)?.[1].text).toBe("draft");
  expect(chat.current.draft).toBe("следующий");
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

it("moves a question to a new chat when its thread is gone and the reader is elsewhere", async () => {
  const chat = await openAlgebra();
  await act(() => chat.current.send("про алгебру"));
  const events = vi.mocked(openChatMessageStream).mock.calls[0]?.[2];
  vi.mocked(fetchChatThread).mockResolvedValueOnce(withHistory("calculus"));
  await selectCalculus(chat);
  act(() => {
    events?.onDetachedRejection?.({ code: "thread_not_found", message: "Чат не найден." });
  });
  expect(chat.current.draft).toBe("");
  act(() => {
    chat.current.newChat();
  });
  expect(chat.current).toMatchObject({ draft: "про алгебру", draftError: "Чат не найден." });
});

it.each(["question_too_long", "invalid_context"])(
  "returns a question refused for good (%s) after the reader left its thread, and says why",
  async (code) => {
    const chat = await openAlgebra();
    await act(() => chat.current.send("слишком длинный"));
    const events = vi.mocked(openChatMessageStream).mock.calls[0]?.[2];
    vi.mocked(fetchChatThread).mockResolvedValueOnce(withHistory("calculus"));
    await selectCalculus(chat);
    act(() => {
      events?.onDetachedRejection?.({ code, message: "Сократи вопрос." });
    });
    expect(chat.current.draft).toBe("");
    expect(chat.current.draftError).toBeNull();
    vi.mocked(fetchChatThread).mockResolvedValueOnce(withHistory("algebra"));
    await act(async () => {
      chat.current.selectThread("algebra");
      await Promise.resolve();
    });
    expect(chat.current.draft).toBe("слишком длинный");
    expect(chat.current.draftError).toBe("Сократи вопрос.");
    expect(chat.current.messages.filter((m) => m.contentTex === "слишком длинный")).toEqual([]);
  },
);

it("shows an unconfirmed question in the history where it was asked", async () => {
  const chat = await openAlgebra();
  await act(() => chat.current.send("без ответа сервера"));
  const page = { course: "", docId: "" };
  await restoreAlgebra(chat, [
    { ...makeUserMsg("Раньше", null, page), createdAt: 1 },
    { ...makeAssistantMsg(page), contentTex: "Ответ", createdAt: 2, status: "done" },
    { ...makeUserMsg("Позже", null, page), createdAt: Date.now() + 60_000 },
    { ...makeAssistantMsg(page), contentTex: "Второй ответ", createdAt: 3, status: "done" },
  ]);
  expect(chat.current.messages.map((message) => message.contentTex)).toEqual([
    "Раньше",
    "Ответ",
    "без ответа сервера",
    "Позже",
    "Второй ответ",
  ]);
});
