import { act, renderHook } from "@testing-library/react";
import { expect, it } from "vitest";

import type { ChatQuote, ChatUser } from "#web/domain/chat/model.ts";
import type { UnsentQuestion } from "#web/shared/chat/stream/types.ts";

import { forgetDraftsInMemory } from "#web/shared/chat/session/draft-storage.ts";
import { useComposerDrafts } from "#web/shared/chat/session/use-composer-drafts.ts";
import { makeUserMsg } from "#web/shared/chat/stream/helpers.ts";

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
const unsentQuestion = {
  contentTex: "Не отправилось",
  quote: null,
  errorMessage: "Сбой",
  threadId: "t1",
} as UnsentQuestion;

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
  expect(fresh.unsent).toBeNull();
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
  act(() => {
    hook.result.current.forThread("t1").rejectQuestion(unsentQuestion);
  });
  act(() => {
    hook.result.current.leaveThread("t1");
  });
  const fresh = hook.result.current.forThread(null);
  expect(fresh.text).toBe("Почему так?");
  expect(fresh.unsent).toBeNull();
  expect(fresh.draftError).toBeNull();
  const old = hook.result.current.forThread("t1");
  expect(old.unsent).toEqual(unsentQuestion);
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
  const pending = { ...unsentQuestion, pendingRequestId: "q", errorMessage: null };
  const other = { ...pending, threadId: "other", pendingRequestId: "q-other" };
  act(() => {
    hook.result.current.forThread("t1").updateUnconfirmed("q", pending);
    hook.result.current.forThread("other").updateUnconfirmed("q-other", other);
  });
  act(() => {
    hook.result.current.forThread("t1").onLogin(account);
    hook.rerender({ user: account });
  });
  expect(hook.result.current.forThread("t1").unconfirmed).toEqual([pending]);
  expect(hook.result.current.forThread("other").unconfirmed).toEqual([other]);
  hook.rerender({ user: { id: 2, name: "Другой" } });
  expect(hook.result.current.forThread("t1").unconfirmed).toEqual([]);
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
        question: { ...makeUserMsg("секрет", null, page), pendingRequestId: "q", threadId: "t1" },
        unsent: "archive",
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
    expect(next.result.current.forThread("t1").unconfirmed).toEqual([]);
  },
);

it("claims guest requests across a thread switch during explicit login without resuming the prior draft", () => {
  const view = renderDraftOwner(null);
  const pending = { ...unsentQuestion, pendingRequestId: "q", errorMessage: null };
  act(() => {
    view.result.current.forThread("t1").updateUnconfirmed("q", pending);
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
  expect(view.result.current.forThread("t1").unconfirmed).toEqual([pending]);
});

it("does not claim pending guest questions on a passive account change", () => {
  const view = renderDraftOwner(null);
  act(() => {
    view.result.current
      .forThread("t1")
      .updateUnconfirmed("q", { ...unsentQuestion, pendingRequestId: "q" });
  });
  view.rerender({ user: account });
  expect(view.result.current.forThread("t1").unconfirmed).toEqual([]);
});

it("brings every thread's draft back after the page is loaded again", () => {
  const first = withThreadDraft();
  const question: UnsentQuestion = {
    ...makeUserMsg("Не отправилось", quote, page),
    errorMessage: "Сбой",
    status: "error",
    threadId: "t2",
  };
  const pending = { ...question, errorMessage: null, pendingRequestId: "q" };
  act(() => {
    first.result.current.forThread(null).setDraft("Новый вопрос");
    first.result.current.forThread("t2").refuseTurn("refused", question);
    first.result.current.forThread("t2").updateUnconfirmed("q", pending);
  });
  first.unmount();
  forgetDraftsInMemory();

  const { forThread } = renderDraftOwner(account).result.current;
  expect(forThread("t1")).toMatchObject({ quote, quotePage: page, text: "Почему так?" });
  expect(forThread(null).text).toBe("Новый вопрос");
  expect(forThread("t2")).toMatchObject({ unconfirmed: [pending], unsent: question });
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

const newChatQuestion = (id: string): UnsentQuestion => ({
  ...makeUserMsg(id, null, page),
  id,
  status: "error",
  threadId: null,
});

it("keeps both the account's and the guest's questions when their chats meet at login", () => {
  const view = renderDraftOwner(account);
  const ask = (name: string) => {
    act(() => {
      const fresh = view.result.current.forThread(null);
      const pending = { ...newChatQuestion(`${name}-pending`), pendingRequestId: `${name}-q` };
      fresh.updateUnconfirmed(`${name}-q`, pending);
      fresh.refuseTurn("r", newChatQuestion(`${name}-unsent`));
    });
  };
  ask("account");
  view.rerender({ user: null });
  ask("guest");
  act(() => {
    view.result.current.forThread(null).onLogin(account);
    view.rerender({ user: account });
  });
  const { unconfirmed, unsent } = view.result.current.forThread(null);
  expect(unsent?.contentTex).toBe("guest-unsent");
  expect(new Set(unconfirmed.map((question) => question.contentTex))).toEqual(
    new Set(["account-pending", "account-unsent", "guest-pending"]),
  );
});

it("drops a question the history confirms, whichever chat it was sent from", () => {
  const view = renderDraftOwner(account);
  act(() => {
    view.result.current
      .forThread(null)
      .updateUnconfirmed("q", { ...unsentQuestion, pendingRequestId: "q" });
  });
  act(() => {
    view.result.current
      .forThread("t1")
      .confirmFrom([{ ...makeUserMsg("", null, page), clientRequestId: "q" }]);
  });
  expect(view.result.current.forThread(null).unconfirmed).toEqual([]);
});

it("leaves a repeated question under its id: the server may have answered the first attempt", () => {
  localStorage.clear();
  const view = renderDraftOwner(account);
  act(() => {
    const t1 = view.result.current.forThread("t1");
    t1.updateUnconfirmed("q", { ...newChatQuestion("вопрос"), pendingRequestId: "q" });
    t1.rememberInterrupted("q", true);
  });
  view.rerender({ user: null });
  seedChatAuth({ user: account, sessionToken: "renewed" });
  view.rerender({ user: account });
  const { text, unconfirmed } = view.result.current.forThread("t1");
  expect(text).toBe("");
  expect(unconfirmed).toMatchObject([{ contentTex: "вопрос", pendingRequestId: "q" }]);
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
  const [aside] = merged.unconfirmed;
  expect(aside).toMatchObject({ contentTex: "вопрос A", quote: { tex: "цитата A" } });
  act(() => {
    merged.editQuestion(aside?.id ?? "");
  });
  const edited = view.result.current.forThread(null);
  expect(edited).toMatchObject({ text: "вопрос A", quote: { tex: "цитата A" }, quotePage: page });
  // What was in the composer is a question of its own, not the edited one with another text.
  expect(edited.unconfirmed[0]?.id).not.toBe(aside?.id);
  expect(edited.unconfirmed).toMatchObject([
    { contentTex: "вопрос B", quote: { tex: "цитата B" } },
  ]);
});
