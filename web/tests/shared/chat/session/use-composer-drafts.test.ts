import { act, renderHook } from "@testing-library/react";
import { expect, it } from "vitest";

import type { ChatQuote, ChatUser } from "#web/domain/chat/model.ts";
import type { UnsentQuestion } from "#web/shared/chat/stream/types.ts";

import { useComposerDrafts } from "#web/shared/chat/session/use-composer-drafts.ts";

import { seedChatAuth } from "../../../support/chat-auth.ts";

const account: ChatUser = { id: 1, name: "Студент" };

it("drops a pending login migration when the remounted chat opens on another page", () => {
  const first = renderHook(({ page, user }) => useComposerDrafts(page, user), {
    initialProps: { page: "/algebra/a", user: null as ChatUser | null },
  });
  act(() => {
    first.result.current.forThread(null).setDraft("Почему так?");
  });
  // The account arrives in the same update as the login.
  act(() => {
    first.result.current.forThread(null).onLogin(account);
    first.rerender({ page: "/algebra/a", user: account });
  });
  expect(first.result.current.migration).not.toBeNull();
  first.unmount();

  const second = renderHook(() => useComposerDrafts("/algebra/b", account));
  expect(second.result.current.migration).toBeNull();
});

it("keeps the pending migration when the chat remounts on the same page", () => {
  const first = renderHook(({ user }) => useComposerDrafts("/algebra/a", user), {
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

  const second = renderHook(() => useComposerDrafts("/algebra/a", account));
  expect(second.result.current.migration).not.toBeNull();
  expect(second.result.current.forThread(null).text).toBe("Почему так?");
});

const quote: ChatQuote = { blockId: "def-1", label: "Определение 1.1", tex: "Фрагмент" };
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
  const hook = renderHook(() => useComposerDrafts("/algebra/a", account));
  act(() => {
    const t1 = hook.result.current.forThread("t1");
    t1.setDraft("Почему так?");
    t1.setQuote(quote);
  });
  return hook;
};

it("moves the text and quote of the thread on screen into the new chat", () => {
  const hook = withThreadDraft();
  act(() => {
    hook.result.current.leaveThread(true, "t1");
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
    hook.result.current.leaveThread(true, "t1");
  });
  const old = hook.result.current.forThread("t1");
  expect(old.text).toBe("");
  expect(old.quote).toBeNull();
});

it("leaves a quote of an answer with its thread and carries only the text", () => {
  const hook = withThreadDraft();
  act(() => {
    hook.result.current.forThread("t1").setQuote(answerQuote);
  });
  act(() => {
    hook.result.current.leaveThread(true, "t1");
  });
  const fresh = hook.result.current.forThread(null);
  expect(fresh.text).toBe("Почему так?");
  expect(fresh.quote).toBeNull();
  const old = hook.result.current.forThread("t1");
  expect(old.text).toBe("");
  expect(old.quote).toEqual(answerQuote);
});

it("carries nothing when the old draft is only a quote of an answer", () => {
  const hook = renderHook(() => useComposerDrafts("/algebra/a", account));
  act(() => {
    hook.result.current.forThread("t1").setQuote(answerQuote);
  });
  act(() => {
    hook.result.current.leaveThread(true, "t1");
  });
  expect(hook.result.current.forThread(null).quote).toBeNull();
  expect(hook.result.current.forThread("t1").quote).toEqual(answerQuote);
});

it("keeps the unsent question and the error with the old thread", () => {
  const hook = withThreadDraft();
  act(() => {
    hook.result.current.forThread("t1").rejectQuote(unsentQuestion);
  });
  act(() => {
    hook.result.current.leaveThread(true, "t1");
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

it("starts the new chat empty when the old draft is empty", () => {
  const hook = renderHook(() => useComposerDrafts("/algebra/a", account));
  act(() => {
    hook.result.current.forThread(null).setDraft("Старый черновик");
  });
  act(() => {
    hook.result.current.leaveThread(true, "t1");
  });
  const fresh = hook.result.current.forThread(null);
  expect(fresh.text).toBe("");
  expect(fresh.quote).toBeNull();
});

it("clears the draft of the new chat when nothing is carried", () => {
  const hook = renderHook(() => useComposerDrafts("/algebra/a", account));
  act(() => {
    hook.result.current.forThread(null).setDraft("Черновик");
    hook.result.current.forThread("t1").setDraft("Чужой");
  });
  act(() => {
    hook.result.current.leaveThread(true);
  });
  expect(hook.result.current.forThread(null).text).toBe("");
  expect(hook.result.current.forThread("t1").text).toBe("Чужой");
});

it("keeps each thread's draft with its thread when only leaving", () => {
  const hook = withThreadDraft();
  act(() => {
    hook.result.current.leaveThread(false);
  });
  expect(hook.result.current.forThread("t1").text).toBe("Почему так?");
  expect(hook.result.current.forThread(null).text).toBe("");
});

it("preserves each guest thread's unconfirmed requests on explicit login only", () => {
  const hook = renderHook(({ user }) => useComposerDrafts("page", user), {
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
  renderHook(({ user }) => useComposerDrafts("page", user), {
    initialProps: { user: initialUser },
  });

it("carries an interrupted account request through the guest shell remount and restores it only to its owner", () => {
  const first = renderDraftOwner(account);
  act(() => {
    first.result.current.forThread("t1").rememberInterrupted({
      activeThreadId: "t1",
      docContext: { course: "", docId: "" },
      text: "секрет",
      quote: null,
    });
    first.rerender({ user: null });
  });
  first.unmount();
  const next = renderDraftOwner(null);
  expect(next.result.current.forThread("t1").draftError).toMatch(/вход/i);
  next.rerender({ user: { id: 2, name: "Другой" } });
  expect(next.result.current.forThread("t1").text).toBe("");
  seedChatAuth({ user: account, sessionToken: "renewed" });
  next.rerender({ user: account });
  expect(next.result.current.forThread("t1").text).toBe("секрет");
});

it("claims guest requests across a thread switch during explicit login without resuming the prior draft", () => {
  const view = renderDraftOwner(null);
  const pending = { ...unsentQuestion, pendingRequestId: "q", errorMessage: null };
  act(() => {
    view.result.current.forThread("t1").updateUnconfirmed("q", pending);
    view.result.current.forThread("t1").setDraft("черновик до перехода");
  });
  const completeLogin = view.result.current.forThread("t1").onLogin;
  act(() => {
    view.result.current.leaveThread(false);
  });
  act(() => {
    completeLogin(account);
    view.rerender({ user: account });
  });
  expect(view.result.current.migration).toBeNull();
  expect(view.result.current.forThread("t1").text).toBe("");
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
