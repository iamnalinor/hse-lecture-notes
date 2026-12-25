import type { ReactNode } from "react";

import { act, renderHook } from "@testing-library/react";
import { MemoryRouter, useNavigate } from "react-router";
import { expect, it, vi } from "vitest";

import { ensureChatAllowance, fetchChatThread } from "#web/api/chat/client.ts";
import { openChatMessageStream } from "#web/api/chat/stream.ts";
import { ChatProvider, useChat } from "#web/shared/chat/session/context.tsx";
import { makeAssistantMsg, makeUserMsg, requestIdOf } from "#web/shared/chat/stream/helpers.ts";

import { seedChatAuth } from "../../../../support/chat-auth.ts";

const {
  allowance,
  disconnectRequest,
  mount,
  openAlgebra,
  openSavedNullRun,
  restoreAlgebra,
  thread,
} = await vi.hoisted(async () => await import("../../../../support/chat-session.tsx"));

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

it("shows a late rejection in the open chat after the reader moved to another page", async () => {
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
  expect(view.current.chat.messages[0]).toMatchObject({
    contentTex: "Вопрос к A",
    unsent: { kind: "postponed" },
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

it("recovers an existing thread's unconfirmed question after switching away", async () => {
  const chat = await openAlgebra();
  const id = await disconnectRequest(chat, "неподтвержденный вопрос");
  await restoreAlgebra(chat);
  const pending = chat.current.messages.find(
    (message) => message.contentTex === "неподтвержденный вопрос",
  );
  expect(requestIdOf(pending)).toBe(id);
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
  expect(chat.current.messages.map((m) => requestIdOf(m))).toContain(id);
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

it.each(["first attempt", "repeat"])(
  "returns a question refused twice only once (refused first: %s)",
  async (first) => {
    const chat = mount();
    await act(() => chat.current.send("Вопрос"));
    act(() => {
      chat.current.newChat();
    });
    await act(() => chat.current.retryMessage(chat.current.messages[0]?.id ?? ""));
    const [original, repeat] = vi.mocked(openChatMessageStream).mock.calls.map((call) => call[2]);
    const refusal = { code: "question_too_long", message: "Слишком длинный" };
    const inOrder = [
      () => original?.onDetachedRejection?.(refusal),
      () => repeat?.onError(refusal),
    ];
    const refusals = first === "repeat" ? inOrder.toReversed() : inOrder;
    for (const refuse of refusals) {
      act(() => {
        refuse();
      });
    }
    expect(chat.current.draft).toBe("Вопрос");
    expect(chat.current.messages).toHaveLength(0);
  },
);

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
  const pending = chat.current.messages.find((m) => requestIdOf(m) === id);
  await act(() => chat.current.retryMessage(pending?.id ?? ""));
  expect(chat.current.messages.find((m) => m.contentTex === "вторая")?.unsent?.kind).toBe(
    "postponed",
  );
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
  const pending = chat.current.messages.find((message) => requestIdOf(message) === id);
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
