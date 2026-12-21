import type { ReactNode } from "react";

import { act, renderHook } from "@testing-library/react";
import { MemoryRouter, useNavigate } from "react-router";
import { describe, expect, it, vi } from "vitest";

import { ensureChatAllowance, fetchChatThread, type ThreadResponse } from "#web/api/chat/client.ts";
import { openChatMessageStream } from "#web/api/chat/stream.ts";
import { postChatLaunch } from "#web/shared/chat/launch-store.ts";
import { ChatProvider, useChat } from "#web/shared/chat/session/context.tsx";
import { forgetShownThreads } from "#web/shared/chat/session/use-thread-state.ts";
import { makeAssistantMsg, makeUserMsg } from "#web/shared/chat/stream/helpers.ts";

import { seedChatAuth } from "../../../../support/chat-auth.ts";

const {
  allowance,
  chatWrapper,
  failToOpenCalculus,
  lastThread,
  mockLogin,
  mount,
  noHistory,
  openAlgebra,
  refuseLatestSend,
  selectCalculus,
  shownEarlier,
  thread,
  withHistory,
} = await vi.hoisted(async () => await import("../../../../support/chat-session.tsx"));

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
