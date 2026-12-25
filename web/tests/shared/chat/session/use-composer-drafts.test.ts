import { act, renderHook } from "@testing-library/react";
import { expect, it } from "vitest";

import type { ChatQuote, ChatUser, UnsentState } from "#web/domain/chat/model.ts";
import type { UnsentQuestion } from "#web/shared/chat/stream/types.ts";

import { forgetDraftsInMemory } from "#web/shared/chat/session/draft-storage.ts";
import { useComposerDrafts } from "#web/shared/chat/session/use-composer-drafts.ts";
import { makeQuestion, makeUserMsg } from "#web/shared/chat/stream/helpers.ts";

import { seedChatAuth } from "../../../support/chat-auth.ts";

const account: ChatUser = { id: 1, name: "Студент" };

it("keeps the pending migration when the chat remounts", () => {
  const first = renderHook(({ user }) => useComposerDrafts(user), {
    initialProps: { user: null as ChatUser | null },
  });
  act(() => {
    first.result.current.forThread(null).setDraft("Почему так?");
  });
  act(() => {
    first.result.current.forThread(null).onLogin(account);
    first.rerender({ user: account });
  });
  first.unmount();

  const second = renderHook(() => useComposerDrafts(account));
  expect(second.result.current.migration).not.toBeNull();
  expect(second.result.current.forThread(null).text).toBe("Почему так?");
});

const quote: ChatQuote = { blockId: "def-1", label: "Определение 1.1", tex: "Фрагмент" };
const page = { course: "algebra", docId: "a" };
const answerQuote: ChatQuote = {
  label: "Ответ ассистента",
  messageId: "a1",
  tex: "Фрагмент ответа",
};
const ask = (text: string, threadId: null | string, unsent: UnsentState): UnsentQuestion =>
  makeQuestion({ activeThreadId: threadId, docContext: page, quote: null, text }, unsent);
const unconfirmed = (requestId: string): UnsentState => ({ kind: "unconfirmed", requestId });

const withThreadDraft = () => {
  const hook = renderHook(() => useComposerDrafts(account));
  act(() => {
    const t1 = hook.result.current.forThread("t1");
    t1.setDraft("Почему так?");
    t1.setQuote(quote, page);
  });
  return hook;
};

it("moves the text and quote of the thread on screen into the new chat", () => {
  const hook = withThreadDraft();
  act(() => {
    hook.result.current.leaveThread("t1");
  });
  const fresh = hook.result.current.forThread(null);
  expect(fresh.text).toBe("Почему так?");
  expect(fresh.quote).toEqual(quote);
  expect(fresh.draftError).toBeNull();
  expect(fresh.questions).toEqual([]);
});

it("removes the draft of the old thread after carrying it", () => {
  const hook = withThreadDraft();
  act(() => {
    hook.result.current.leaveThread("t1");
  });
  const old = hook.result.current.forThread("t1");
  expect(old.text).toBe("");
  expect(old.quote).toBeNull();
});

it("leaves a quote of an answer with its thread and carries only the text", () => {
  const hook = withThreadDraft();
  act(() => {
    hook.result.current.forThread("t1").setQuote(answerQuote, page);
  });
  act(() => {
    hook.result.current.leaveThread("t1");
  });
  const fresh = hook.result.current.forThread(null);
  expect(fresh.text).toBe("Почему так?");
  expect(fresh.quote).toBeNull();
  const old = hook.result.current.forThread("t1");
  expect(old.text).toBe("");
  expect(old.quote).toEqual(answerQuote);
});

it("carries nothing when the old draft is only a quote of an answer", () => {
  const hook = renderHook(() => useComposerDrafts(account));
  act(() => {
    hook.result.current.forThread("t1").setQuote(answerQuote, page);
  });
  act(() => {
    hook.result.current.leaveThread("t1");
  });
  expect(hook.result.current.forThread(null).quote).toBeNull();
  expect(hook.result.current.forThread("t1").quote).toEqual(answerQuote);
});

it("keeps the unsent question and the error with the old thread", () => {
  const hook = withThreadDraft();
  const asked = ask("Не отправилось", "t1", unconfirmed("q"));
  act(() => {
    const t1 = hook.result.current.forThread("t1");
    t1.fileQuestion(asked);
    const refusal = { quote: null, threadId: "t1", reason: "Сбой" };
    t1.rejectQuestion("q", refusal);
    // The same request sent twice is refused twice.
    t1.rejectQuestion("q", refusal);
  });
  act(() => {
    hook.result.current.leaveThread("t1");
  });
  const fresh = hook.result.current.forThread(null);
  expect(fresh.text).toBe("Почему так?");
  expect(fresh.questions).toEqual([]);
  expect(fresh.draftError).toBeNull();
  const old = hook.result.current.forThread("t1");
  expect(old.questions).toEqual([{ ...asked, unsent: { kind: "to-edit" } }]);
  expect(old.draftError).toBe("Сбой");
  expect(old.text).toBe("");
});

it("keeps what was typed in the new chat, whatever the reader comes from", () => {
  const hook = withThreadDraft();
  act(() => {
    hook.result.current.forThread(null).setDraft("Старый черновик");
  });
  act(() => {
    hook.result.current.leaveThread();
  });
  expect(hook.result.current.forThread(null).text).toBe("Старый черновик");
  act(() => {
    hook.result.current.leaveThread("t1");
  });
  expect(hook.result.current.forThread(null).text).toBe("Старый черновик\nПочему так?");
  expect(hook.result.current.forThread(null).quote).toEqual(quote);
});

it("keeps each thread's draft with its thread when only leaving", () => {
  const hook = withThreadDraft();
  act(() => {
    hook.result.current.leaveThread();
  });
  expect(hook.result.current.forThread("t1").text).toBe("Почему так?");
  expect(hook.result.current.forThread(null).text).toBe("");
});

it("preserves each guest thread's unconfirmed requests on explicit login only", () => {
  const hook = renderHook(({ user }) => useComposerDrafts(user), {
    initialProps: { user: null as ChatUser | null },
  });
  const pending = ask("Не отправилось", "t1", unconfirmed("q"));
  const other = ask("Не отправилось", "other", unconfirmed("q-other"));
  act(() => {
    hook.result.current.forThread("t1").fileQuestion(pending);
    hook.result.current.forThread("other").fileQuestion(other);
  });
  act(() => {
    hook.result.current.forThread("t1").onLogin(account);
    hook.rerender({ user: account });
  });
  expect(hook.result.current.forThread("t1").questions).toEqual([pending]);
  expect(hook.result.current.forThread("other").questions).toEqual([other]);
  hook.rerender({ user: { id: 2, name: "Другой" } });
  expect(hook.result.current.forThread("t1").questions).toEqual([]);
});

const renderDraftOwner = (initialUser: ChatUser | null) =>
  renderHook(({ user }) => useComposerDrafts(user), {
    initialProps: { user: initialUser },
  });

it.each([false, true])(
  "returns an interrupted question only to its account (page loaded again: %s)",
  (isReloaded) => {
    localStorage.clear();
    const first = renderDraftOwner(account);
    act(() => {
      const t1 = first.result.current.forThread("t1");
      t1.startTurn({
        question: ask("секрет", "t1", unconfirmed("q")),
        repeated: undefined,
      });
      t1.rememberInterrupted("q", false);
    });
    first.rerender({ user: null });
    first.unmount();
    if (isReloaded) {
      forgetDraftsInMemory();
    }
    const next = renderDraftOwner(null);
    expect(next.result.current.forThread("t1").draftError).toMatch(/вход/i);
    next.rerender({ user: { id: 2, name: "Другой" } });
    expect(next.result.current.forThread("t1").text).toBe("");
    seedChatAuth({ user: account, sessionToken: "renewed" });
    next.rerender({ user: account });
    expect(next.result.current.forThread("t1").text).toBe("секрет");
    expect(next.result.current.forThread("t1").questions).toEqual([]);
  },
);

it("claims guest requests across a thread switch during explicit login without resuming the prior draft", () => {
  const view = renderDraftOwner(null);
  const pending = ask("Не отправилось", "t1", unconfirmed("q"));
  act(() => {
    view.result.current.forThread("t1").fileQuestion(pending);
    view.result.current.forThread("t1").setDraft("черновик до перехода");
  });
  const completeLogin = view.result.current.forThread("t1").onLogin;
  act(() => {
    view.result.current.leaveThread();
  });
  act(() => {
    completeLogin(account);
    view.rerender({ user: account });
  });
  expect(view.result.current.migration).toBeNull();
  expect(view.result.current.forThread("t1").text).toBe("черновик до перехода");
  expect(view.result.current.forThread("t1").questions).toEqual([pending]);
});

it("does not claim pending guest questions on a passive account change", () => {
  const view = renderDraftOwner(null);
  act(() => {
    view.result.current.forThread("t1").fileQuestion(ask("Не отправилось", "t1", unconfirmed("q")));
  });
  view.rerender({ user: account });
  expect(view.result.current.forThread("t1").questions).toEqual([]);
});

it("brings every thread's draft back after the page is loaded again", () => {
  const first = withThreadDraft();
  const states: readonly UnsentState[] = [
    unconfirmed("q"),
    { kind: "postponed", isResumable: true },
    { kind: "to-edit" },
  ];
  const questions = states.map((unsent) => ({ ...ask("Не отправилось", "t2", unsent), quote }));
  act(() => {
    first.result.current.forThread(null).setDraft("Новый вопрос");
    for (const question of questions) {
      first.result.current.forThread("t2").fileQuestion(question);
    }
  });
  first.unmount();
  forgetDraftsInMemory();

  const { forThread } = renderDraftOwner(account).result.current;
  expect(forThread("t1")).toMatchObject({ quote, quotePage: page, text: "Почему так?" });
  expect(forThread(null).text).toBe("Новый вопрос");
  expect(forThread("t2").questions).toEqual(questions);
});

it("starts with no drafts when the saved ones are unreadable", () => {
  sessionStorage.setItem("hse_chat_drafts:1", '{"drafts":[["t1",{"text":1}]]}');
  expect(renderDraftOwner(account).result.current.forThread("t1").text).toBe("");
});

it("returns the drafts of an account whose session expired, and shows them to nobody else", () => {
  const view = renderDraftOwner(account);
  act(() => {
    view.result.current.forThread("t1").setDraft("секрет");
  });
  view.rerender({ user: null });
  expect(view.result.current.forThread("t1").text).toBe("");
  view.rerender({ user: { id: 2, name: "Другой" } });
  expect(view.result.current.forThread("t1").text).toBe("");
  view.rerender({ user: account });
  expect(view.result.current.forThread("t1").text).toBe("секрет");
});

/** Asks in the new chat; the server refuses for now. */
const askRefused = (view: ReturnType<typeof renderDraftOwner>, text: string) => {
  act(() => {
    const fresh = view.result.current.forThread(null);
    fresh.startTurn({ question: ask(text, null, unconfirmed(text)), repeated: undefined });
    fresh.postponeQuestion(text, true);
  });
};

it("keeps both the account's and the guest's questions at login and repeats only the guest's latest", () => {
  const view = renderDraftOwner(account);
  askRefused(view, "account");
  view.rerender({ user: null });
  askRefused(view, "guest");
  askRefused(view, "guest-latest");
  act(() => {
    view.result.current.forThread(null).onLogin(account);
    view.rerender({ user: account });
  });
  expect(view.result.current.forThread(null).questions.map((item) => item.contentTex)).toEqual([
    "account",
    "guest",
    "guest-latest",
  ]);
  expect(view.result.current.migration?.resume?.contentTex).toBe("guest-latest");
});

it("does not repeat at login a question the reader asked another one after", () => {
  const view = renderDraftOwner(null);
  askRefused(view, "прежний");
  act(() => {
    const fresh = view.result.current.forThread(null);
    fresh.startTurn({ question: ask("новый", null, unconfirmed("q")), repeated: undefined });
    fresh.dropQuestion("q");
  });
  act(() => {
    view.result.current.forThread(null).onLogin(account);
    view.rerender({ user: account });
  });
  expect(view.result.current.migration).toMatchObject({ resume: null });
  expect(view.result.current.forThread(null).questions).toHaveLength(1);
});

it("moves the questions the server never took to the chat it named, and leaves an unconfirmed one", () => {
  const view = renderDraftOwner(account);
  askRefused(view, "отложен");
  act(() => {
    const fresh = view.result.current.forThread(null);
    fresh.fileQuestion(ask("без ответа", null, unconfirmed("q")));
    fresh.assignThread("t9");
  });
  const { forThread } = view.result.current;
  expect(forThread("t9").questions).toMatchObject([{ contentTex: "отложен", threadId: "t9" }]);
  expect(forThread(null).questions).toMatchObject([{ contentTex: "без ответа", threadId: null }]);
});

it("drops a question the history confirms, whichever chat it was sent from", () => {
  const view = renderDraftOwner(account);
  act(() => {
    view.result.current.forThread(null).fileQuestion(ask("Не отправилось", null, unconfirmed("q")));
  });
  act(() => {
    view.result.current
      .forThread("t1")
      .confirmFrom([{ ...makeUserMsg("", null, page), clientRequestId: "q" }]);
  });
  expect(view.result.current.forThread(null).questions).toEqual([]);
});

it("leaves a repeated question under its id: the server may have answered the first attempt", () => {
  localStorage.clear();
  const view = renderDraftOwner(account);
  act(() => {
    const t1 = view.result.current.forThread("t1");
    t1.fileQuestion(ask("вопрос", "t1", unconfirmed("q")));
    t1.rememberInterrupted("q", true);
  });
  view.rerender({ user: null });
  seedChatAuth({ user: account, sessionToken: "renewed" });
  view.rerender({ user: account });
  const { text, questions } = view.result.current.forThread("t1");
  expect(text).toBe("");
  expect(questions).toMatchObject([
    { contentTex: "вопрос", unsent: { kind: "unconfirmed", requestId: "q" } },
  ]);
});

it("sets the account's quoted draft aside when the guest's one has a quote too, and can edit it", () => {
  const view = renderDraftOwner(account);
  const write = (text: string, tex: string) => {
    act(() => {
      const fresh = view.result.current.forThread(null);
      fresh.setDraft(text);
      fresh.setQuote({ ...quote, tex }, page);
    });
  };
  write("вопрос A", "цитата A");
  view.rerender({ user: null });
  write("вопрос B", "цитата B");
  act(() => {
    view.result.current.forThread(null).onLogin(account);
    view.rerender({ user: account });
  });
  const merged = view.result.current.forThread(null);
  expect(merged).toMatchObject({ text: "вопрос B", quote: { tex: "цитата B" } });
  const [aside] = merged.questions;
  expect(aside).toMatchObject({ contentTex: "вопрос A", quote: { tex: "цитата A" } });
  act(() => {
    merged.editQuestion(aside?.id ?? "");
  });
  const edited = view.result.current.forThread(null);
  expect(edited).toMatchObject({ text: "вопрос A", quote: { tex: "цитата A" }, quotePage: page });
  // What was in the composer is a question of its own, not the edited one with another text.
  expect(edited.questions[0]?.id).not.toBe(aside?.id);
  expect(edited.questions).toMatchObject([{ contentTex: "вопрос B", quote: { tex: "цитата B" } }]);
});
