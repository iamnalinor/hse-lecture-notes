import { act } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import type { ChatMessage } from "#web/domain/chat/model.ts";

import { fetchChatRunStatus, fetchChatThread, type ThreadResponse } from "#web/api/chat/client.ts";
import { readStoredDegraded, saveDegraded } from "#web/api/chat/storage.ts";
import { openChatMessageStream } from "#web/api/chat/stream.ts";
import { makeAssistantMsg, makeUserMsg } from "#web/shared/chat/stream/helpers.ts";

import { seedChatAuth } from "../../../../support/chat-auth.ts";

const { failToOpenCalculus, mount, openAlgebra, thread } = await vi.hoisted(
  async () => await import("../../../../support/chat-session.tsx"),
);

const page = { course: "", docId: "" };
const turn = (number: number, status: ChatMessage["status"] = "done"): readonly ChatMessage[] => [
  { ...makeUserMsg(`Вопрос ${number}`, null, page), id: `q${number}`, seq: 2 * number - 1 },
  {
    ...makeAssistantMsg(page),
    contentTex: `Ответ ${number}`,
    id: `a${number}`,
    runId: `r${number}`,
    seq: 2 * number,
    status,
  },
];

const pageOf = (messages: readonly ChatMessage[], beforeSeq: null | number): ThreadResponse => {
  const base = thread("t", messages);
  return base.thread === null ? base : { ...base, thread: { ...base.thread, beforeSeq } };
};

const ids = (chat: ReturnType<typeof mount>) => chat.current.messages.map((item) => item.id);

/** A thread whose last answer runs, with one earlier page opened by the reader. */
const openWithEarlierPage = async () => {
  vi.useFakeTimers();
  seedChatAuth({ browserToken: "browser" });
  vi.mocked(fetchChatThread)
    .mockResolvedValueOnce(pageOf([...turn(3), ...turn(4, "running")], 5))
    .mockResolvedValueOnce(pageOf(turn(2), 3));
  const chat = mount();
  await act(async () => {
    chat.current.toggle();
    await Promise.resolve();
  });
  await act(() => chat.current.loadEarlier());
  expect(ids(chat)).toEqual(["q2", "a2", "q3", "a3", "q4", "a4"]);
  vi.mocked(fetchChatRunStatus).mockResolvedValueOnce({
    assistantMessageId: "a4",
    expiresAt: 1000,
    runId: "r4",
    status: "done",
    threadId: "t",
  });
  return chat;
};

it("keeps the opened earlier pages and their cursor when a finished run reloads the thread", async () => {
  const chat = await openWithEarlierPage();
  vi.mocked(fetchChatThread).mockResolvedValueOnce(pageOf([...turn(3), ...turn(4)], 5));
  await act(() => vi.advanceTimersByTimeAsync(4500));
  expect(ids(chat)).toEqual(["q2", "a2", "q3", "a3", "q4", "a4"]);
  expect(chat.current.messages.at(-1)?.status).toBe("done");
  vi.mocked(fetchChatThread).mockResolvedValueOnce(pageOf(turn(1), null));
  await act(() => chat.current.loadEarlier());
  expect(fetchChatThread).toHaveBeenLastCalledWith("t", undefined, 3);
  expect(ids(chat).slice(0, 3)).toEqual(["q1", "a1", "q2"]);
});

it("shows the reloaded page alone when it does not continue what is on screen", async () => {
  const chat = await openWithEarlierPage();
  vi.mocked(fetchChatThread).mockResolvedValueOnce(pageOf(turn(9), 17));
  await act(() => vi.advanceTimersByTimeAsync(4500));
  expect(ids(chat)).toEqual(["q9", "a9"]);
});

it("keeps the server's reason of a failed thread", async () => {
  const chat = await openAlgebra();
  await failToOpenCalculus(chat);
  expect(chat.current.threadFailure).toEqual(new Error("offline"));
});

it("does not replace a newer warning of another tab when the answer ends", async () => {
  const chat = mount();
  await act(() => chat.current.send("first"));
  const callbacks = vi.mocked(openChatMessageStream).mock.lastCall?.[2];
  const degraded = { active: false };
  act(() =>
    callbacks?.onMeta({
      assistantMessageId: "a",
      degraded,
      runId: "r",
      threadId: "t",
      threadTitle: "first",
      userMessageId: "u",
    }),
  );
  const fromOtherTab = { active: true, restoresAt: Date.now() + 60_000 };
  act(() => {
    saveDegraded(fromOtherTab);
    globalThis.dispatchEvent(new StorageEvent("storage", { key: "hse_chat_degraded:guest" }));
  });
  act(() =>
    callbacks?.onDone({ block: null, degraded, runId: "r", status: "done", steps: [], text: "A" }),
  );
  expect(chat.current.degraded).toEqual(fromOtherTab);
  expect(readStoredDegraded()).toEqual(fromOtherTab);
});

it.each(["refresh", "earlier"])("keeps overlapping pages when %s finishes first", async (first) => {
  const chat = await openWithEarlierPage();
  const earlier = Promise.withResolvers<ThreadResponse>();
  const refresh = Promise.withResolvers<ThreadResponse>();
  vi.mocked(fetchChatThread)
    .mockReturnValueOnce(earlier.promise)
    .mockReturnValueOnce(refresh.promise);
  act(() => {
    void chat.current.loadEarlier();
  });
  await act(() => vi.advanceTimersByTimeAsync(4500));
  const finishEarlier = () => {
    earlier.resolve(pageOf(turn(1), null));
  };
  const finishRefresh = () => {
    refresh.resolve(pageOf([...turn(3), ...turn(4)], 5));
  };
  await act(async () => {
    if (first === "earlier") {
      finishEarlier();
    } else {
      finishRefresh();
    }
    await Promise.resolve();
    if (first === "earlier") {
      finishRefresh();
    } else {
      finishEarlier();
    }
  });
  expect(ids(chat)).toEqual(["q1", "a1", "q2", "a2", "q3", "a3", "q4", "a4"]);
  expect(chat.current.hasEarlier).toBe(false);
  expect(chat.current.messages.at(-1)?.status).toBe("done");
});

it("ignores an earlier page that no longer continues the refreshed messages", async () => {
  const chat = await openWithEarlierPage();
  const earlier = Promise.withResolvers<ThreadResponse>();
  vi.mocked(fetchChatThread)
    .mockReturnValueOnce(earlier.promise)
    .mockResolvedValueOnce(pageOf(turn(9), 17));
  act(() => {
    void chat.current.loadEarlier();
  });
  await act(() => vi.advanceTimersByTimeAsync(4500));
  await act(async () => {
    earlier.resolve(pageOf(turn(1), null));
    await earlier.promise;
  });
  expect(ids(chat)).toEqual(["q9", "a9"]);
  vi.mocked(fetchChatThread).mockResolvedValueOnce(pageOf(turn(8), 15));
  await act(() => chat.current.loadEarlier());
  expect(fetchChatThread).toHaveBeenLastCalledWith("t", undefined, 17);
});
