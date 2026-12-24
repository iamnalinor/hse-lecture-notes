import type { ReactNode } from "react";

import { act, renderHook, waitFor } from "@testing-library/react";
import { MemoryRouter, useNavigate } from "react-router";
import { expect, it, vi } from "vitest";

import { ensureChatAllowance, fetchChatThread, loginViaTelegram } from "#web/api/chat/client.ts";
import { readStoredAuth } from "#web/api/chat/storage.ts";
import { openChatMessageStream } from "#web/api/chat/stream.ts";
import { postChatLaunch } from "#web/shared/chat/launch-store.ts";
import { ChatProvider, useChat } from "#web/shared/chat/session/context.tsx";
import { forgetDraftsInMemory } from "#web/shared/chat/session/draft-storage.ts";
import { forgetShownThreads } from "#web/shared/chat/session/use-thread-state.ts";
import { makeAssistantMsg, makeUserMsg } from "#web/shared/chat/stream/helpers.ts";

import { seedChatAuth } from "../../../../support/chat-auth.ts";

const { allowance, cachedAccess, chatWrapper, lastThread, mount, refuseLatestSend, thread } =
  await vi.hoisted(async () => await import("../../../../support/chat-session.tsx"));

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
    expect(chat.current.draftError).toBe("Контекст слишком большой");
  },
);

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

const mountOnLecture = () =>
  renderHook(() => ({ chat: useChat(), go: useNavigate() }), {
    wrapper: ({ children }: { readonly children: ReactNode }) => (
      <MemoryRouter initialEntries={["/algebra/a"]}>
        <ChatProvider>{children}</ChatProvider>
      </MemoryRouter>
    ),
  }).result;

it("keeps the draft and its quote on every page and sends the quote with the page it is from", async () => {
  const view = mountOnLecture();
  const quote = { blockId: "def-1", label: "Определение", tex: "Фрагмент" };
  act(() => {
    view.current.chat.toggle();
    view.current.chat.openWithQuote(quote);
    view.current.chat.setDraft("Почему так?");
  });
  await act(() => view.current.go("/calculus/b"));
  expect(view.current.chat).toMatchObject({ draft: "Почему так?", isOpen: true, quote });
  await act(() => view.current.go("/"));
  expect(view.current.chat.draft).toBe("Почему так?");
  await act(() => view.current.chat.send());
  expect(vi.mocked(openChatMessageStream).mock.lastCall?.[1]).toMatchObject({
    course: "algebra",
    docId: "a",
    quote,
    text: "Почему так?",
  });
  expect(view.current.chat).toMatchObject({ draft: "", quote: null });
});

it("sends a question without a quote with the page the reader is on", async () => {
  const view = mountOnLecture();
  act(() => {
    view.current.chat.setDraft("О чем лекция?");
  });
  await act(() => view.current.go("/calculus/b"));
  await act(() => view.current.chat.send());
  expect(vi.mocked(openChatMessageStream).mock.lastCall?.[1]).toMatchObject({
    course: "calculus",
    docId: "b",
  });
});

it.each([
  { chat: "the same chat", docId: "a", isNew: false },
  { chat: "a new chat", docId: "b", isNew: true },
])("asks from an opened source about $docId in $chat", async ({ docId, isNew }) => {
  const view = mountOnLecture();
  act(() => {
    view.current.chat.toggle();
  });
  // The panel closes from the handler of the page it navigated away from.
  const { closeForSource } = view.current.chat;
  await act(() => view.current.go("/algebra/b"));
  // The hook reads the address bar, which the memory router leaves alone.
  globalThis.history.replaceState(null, "", "/algebra/b");
  act(() => {
    closeForSource();
  });
  act(() => {
    view.current.chat.toggle();
  });
  if (isNew) {
    act(() => {
      view.current.chat.newChat();
    });
  }
  await act(() => view.current.chat.send("Уточнение"));
  globalThis.history.replaceState(null, "", "/");
  expect(vi.mocked(openChatMessageStream).mock.lastCall?.[1]).toMatchObject({ docId });
});

it("adds a selection from the closed panel and a search query to what is already typed", () => {
  const view = mountOnLecture();
  const quote = { label: "Лекция", tex: "Фрагмент" };
  act(() => {
    view.current.chat.setDraft("Набрал и закрыл");
  });
  act(() => {
    view.current.chat.openWithQuote(quote);
  });
  expect(view.current.chat).toMatchObject({ draft: "Набрал и закрыл", quote });
  act(() => {
    postChatLaunch("определитель");
  });
  expect(view.current.chat).toMatchObject({ draft: "Набрал и закрыл\nопределитель", quote });
});

it("sets a question about one quote aside when the closed panel gets another", async () => {
  const chat = mount();
  const first = { label: "Лекция", tex: "Первый фрагмент" };
  const second = { label: "Лекция", tex: "Второй фрагмент" };
  act(() => {
    chat.current.openWithQuote({ label: "Лекция", tex: "Без вопроса" });
  });
  act(() => {
    chat.current.close();
  });
  act(() => {
    chat.current.openWithQuote(first);
  });
  expect(chat.current.messages).toHaveLength(0);
  act(() => {
    chat.current.setDraft("Вопрос о первом");
  });
  for (const quote of [first, second]) {
    act(() => {
      chat.current.close();
    });
    act(() => {
      chat.current.openWithQuote(quote);
    });
    expect(chat.current.quote).toEqual(quote);
    expect(chat.current.draft).toBe(quote === first ? "Вопрос о первом" : "");
  }
  const [aside] = chat.current.messages;
  expect(aside).toMatchObject({ contentTex: "Вопрос о первом", quote: first });
  await act(() => chat.current.retryMessage(aside?.id ?? ""));
  expect(chat.current).toMatchObject({ draft: "Вопрос о первом", quote: first });
  expect(openChatMessageStream).not.toHaveBeenCalled();
});

it("sets a question aside when another page has the same phrase", async () => {
  const view = mountOnLecture();
  const quote = { label: "Лекция", sectionId: "контекст", tex: "точки разрыва" };
  act(() => {
    view.current.chat.openWithQuote(quote);
  });
  act(() => {
    view.current.chat.setDraft("Вопрос о лекции a");
  });
  act(() => {
    view.current.chat.close();
  });
  await act(() => view.current.go("/algebra/b"));
  act(() => {
    view.current.chat.openWithQuote(quote);
  });
  expect(view.current.chat).toMatchObject({ draft: "", quote });
  const [aside] = view.current.chat.messages;
  await act(() => view.current.chat.retryMessage(aside?.id ?? ""));
  await act(() => view.current.chat.send());
  expect(vi.mocked(openChatMessageStream).mock.lastCall?.[1]).toMatchObject({
    docId: "a",
    quote,
    text: "Вопрос о лекции a",
  });
});

it("repeats a question under its id when the server may have accepted it already", async () => {
  const chat = mount();
  await act(() => chat.current.send("Вопрос"));
  act(() => {
    chat.current.newChat();
  });
  await act(() => chat.current.retryMessage(chat.current.messages[0]?.id ?? ""));
  act(() => {
    vi.mocked(openChatMessageStream).mock.lastCall?.[2].onError({
      code: "client_request_conflict",
      message: "Вопрос уже отправлен.",
    });
  });
  expect(chat.current.draft).toBe("");
  expect(chat.current.messages.at(-1)?.errorMessage).toBe("Вопрос уже отправлен.");
  await act(() => chat.current.retryMessage(chat.current.messages.at(-1)?.id ?? ""));
  const ids = vi.mocked(openChatMessageStream).mock.calls.map(([, sent]) => sent.clientRequestId);
  expect(ids).toHaveLength(3);
  expect(new Set(ids).size).toBe(1);
});

it.each([
  { code: "invalid_context", messageId: undefined, isKept: false },
  { code: "invalid_context", messageId: "answer", isKept: true },
  { code: "thread_not_found", messageId: undefined, isKept: true },
])("returns the question when a repeat cannot succeed: %o", async ({ code, messageId, isKept }) => {
  const chat = mount();
  const quote = { label: "Цитата", tex: "Фрагмент", ...(messageId !== undefined && { messageId }) };
  act(() => {
    chat.current.openWithQuote(quote);
  });
  await act(() => chat.current.send("Вопрос"));
  act(() => {
    vi.mocked(openChatMessageStream).mock.lastCall?.[2].onError({ code, message: "Не найдено." });
  });
  expect(chat.current).toMatchObject({
    draft: "Вопрос",
    draftError: "Не найдено.",
    messages: [],
    quote: isKept ? quote : null,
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

it("keeps a question when the tab is loaded again before the server confirmed it", async () => {
  vi.mocked(ensureChatAllowance).mockReturnValueOnce(Promise.withResolvers<never>().promise);
  const first = renderHook(() => useChat(), { wrapper: chatWrapper });
  await act(async () => {
    void first.result.current.send("Вопрос до ответа сервера");
    await Promise.resolve();
  });
  expect(first.result.current.draft).toBe("");
  expect(first.result.current.messages).toHaveLength(2);
  first.unmount();
  forgetDraftsInMemory();

  const chat = mount();
  const [question] = chat.current.messages;
  expect(question?.contentTex).toBe("Вопрос до ответа сервера");
  await act(() => chat.current.retryMessage(question?.id ?? ""));
  expect(vi.mocked(openChatMessageStream).mock.lastCall?.[1]).toMatchObject({
    clientRequestId: question?.pendingRequestId,
    text: "Вопрос до ответа сервера",
  });
});

it("keeps a refused question when the reader sends another one", async () => {
  const chat = mount();
  await act(() => chat.current.send("Первый"));
  refuseLatestSend({ code: "auth_required" });
  act(() => {
    chat.current.clearBlock();
  });
  await act(() => chat.current.send("Второй"));
  expect(vi.mocked(openChatMessageStream).mock.lastCall?.[1].text).toBe("Второй");
  refuseLatestSend({ code: "auth_required" });
  expect(chat.current.messages.map((message) => message.contentTex)).toEqual(["Первый", "Второй"]);
});

it("keeps a question on its way when the reader has typed another and opens a new chat", async () => {
  vi.mocked(ensureChatAllowance).mockReturnValueOnce(Promise.withResolvers<never>().promise);
  const chat = mount();
  await act(async () => {
    void chat.current.send("Первый");
    await Promise.resolve();
  });
  act(() => {
    chat.current.setDraft("Второй");
  });
  act(() => {
    chat.current.newChat();
  });
  expect(chat.current.draft).toBe("Второй");
  expect(chat.current.messages.map((message) => message.contentTex)).toEqual(["Первый"]);
});

it("offers to edit a question refused for good while the reader typed the next one", async () => {
  const chat = mount();
  await act(() => chat.current.send("Слишком длинный"));
  act(() => {
    chat.current.setDraft("Следующий");
  });
  act(() => {
    vi.mocked(openChatMessageStream).mock.lastCall?.[2].onError({
      code: "question_too_long",
      message: "Вопрос слишком длинный.",
    });
  });
  expect(chat.current.draft).toBe("Следующий");
  expect(chat.current.draftError).toBe("Вопрос слишком длинный.");
  expect(chat.current.messages).toHaveLength(1);
  const [refused] = chat.current.messages;
  expect(refused).toMatchObject({
    contentTex: "Слишком длинный",
    errorMessage: "Вопрос слишком длинный.",
  });
  await act(() => chat.current.retryMessage(refused?.id ?? ""));
  expect(openChatMessageStream).toHaveBeenCalledOnce();
  expect(chat.current.draft).toBe("Слишком длинный");
  expect(chat.current.messages.map((message) => message.contentTex)).toEqual(["Следующий"]);
});

it("drops an unconfirmed question once the account's last thread holds it, also when a new chat opens", async () => {
  seedChatAuth({ browserToken: "browser" });
  const first = renderHook(() => useChat(), { wrapper: chatWrapper });
  await act(async () => {
    first.result.current.toggle();
    await Promise.resolve();
  });
  await act(() => first.result.current.send("Уже отвечен"));
  act(() => {
    first.result.current.close();
  });
  const id = vi.mocked(openChatMessageStream).mock.lastCall?.[1].clientRequestId ?? "";
  first.unmount();
  forgetDraftsInMemory();
  forgetShownThreads();

  const page = { course: "", docId: "" };
  const question = { ...makeUserMsg("Уже отвечен", null, page), clientRequestId: id };
  const answer = { ...makeAssistantMsg(page), status: "done" as const };
  vi.mocked(fetchChatThread).mockResolvedValue(thread("answered", [question, answer]));
  const chat = mount();
  expect(chat.current.messages).toHaveLength(1);
  await act(async () => {
    chat.current.toggle();
    await Promise.resolve();
  });
  await waitFor(() => {
    expect(chat.current.messages).toHaveLength(0);
  });
  expect(chat.current.activeThreadId).toBeNull();
});
