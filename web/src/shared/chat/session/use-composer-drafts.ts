import { useEffect, useState } from "react";

import type { ChatQuote, ChatUser } from "#web/domain/chat/model.ts";

import { readStoredAuth } from "#web/api/chat/storage.ts";

import type { SendArgs, UnsentQuestion } from "../stream/types.ts";

import { interruptedQuestion, updateUnconfirmed } from "./question-recovery.ts";

type Draft = {
  readonly text: string;
  readonly quote: ChatQuote | null;
  readonly draftError: null | string;
  readonly unsent: null | UnsentQuestion;
};
const empty: Draft = { text: "", quote: null, unsent: null, draftError: null };
type Store = {
  readonly owner: null | number;
  readonly page: string;
  readonly revision: number;
  readonly assignment: null | { readonly from: string; readonly to: string };
  readonly drafts: ReadonlyMap<string, Draft>;
  readonly unconfirmed: ReadonlyMap<string, readonly UnsentQuestion[]>;
  readonly migration: null | { threadId: null | string; resume: null | UnsentQuestion };
};
const initial = (owner: null | number, page: string): Store => ({
  owner,
  page,
  revision: 0,
  assignment: null,
  drafts: new Map(),
  unconfirmed: new Map(),
  migration: null,
});
const scope = (page: string, threadId: null | string) => JSON.stringify([page, threadId]);
const changeDraft = (store: Store, key: string, draft: Draft): Store => {
  const drafts = new Map(store.drafts);
  if (
    draft.text === "" &&
    draft.quote === null &&
    draft.unsent === null &&
    draft.draftError === null
  ) {
    drafts.delete(key);
  } else {
    drafts.set(key, draft);
  }
  const migration = store.migration;
  const isEditingMigratedDraft =
    migration !== null && key === scope(store.page, migration.threadId);
  return {
    ...store,
    drafts,
    migration: isEditingMigratedDraft ? { ...migration, resume: null } : migration,
  };
};

const isEmpty = (draft: Draft) => draft.quote === null && draft.text === "";
const rejectQuote = (current: Draft, message: UnsentQuestion): Draft =>
  isEmpty(current)
    ? { ...current, text: message.contentTex, draftError: message.errorMessage }
    : {
        ...current,
        unsent: message.contentTex === "" ? current.unsent : message,
        draftError: message.errorMessage,
      };

const editUnsent = (current: Draft): Draft => {
  const { unsent } = current;
  if (unsent === null) {
    return current;
  }
  return {
    text: unsent.contentTex,
    quote: unsent.quote,
    draftError: null,
    unsent: isEmpty(current) ? null : { ...unsent, contentTex: current.text, quote: current.quote },
  };
};

type DraftScope = { key: string; page: string; threadId: null | string };
const assignThread = (store: Store, target: DraftScope, id: string): Store => {
  const to = scope(target.page, id);
  const pending = store.drafts.get(target.key);
  const assigned = { ...store, assignment: { from: target.key, to } };
  if (pending === undefined) {
    return assigned;
  }
  const unsent = pending.unsent === null ? null : { ...pending.unsent, threadId: id };
  return changeDraft(changeDraft(assigned, target.key, empty), to, {
    ...pending,
    unsent,
  });
};

/** Input queued just as meta arrives can still use the previous render's composer. */
const assignedInputKey = (prev: Store, rendered: Store, key: string): string => {
  const { assignment } = prev;
  return assignment?.from === key &&
    assignment !== rendered.assignment &&
    prev.revision === rendered.revision
    ? assignment.to
    : key;
};

const migrateGuestDraft = (
  prev: Store,
  account: ChatUser,
  { key, threadId, revision }: DraftScope & { revision: number },
): Store => {
  if (prev.owner !== null) {
    return prev;
  }
  // Explicit login claims this browser's guest runs across all of its threads.
  const migrated = { ...initial(account.id, prev.page), unconfirmed: prev.unconfirmed };
  const current = prev.drafts.get(key);
  if ((current === undefined && !prev.unconfirmed.has(key)) || prev.revision !== revision) {
    return migrated;
  }
  const draft = current ?? empty;
  const resume = draft.unsent?.errorMessage === null && isEmpty(draft) ? draft.unsent : null;
  return {
    ...changeDraft(migrated, key, draft),
    migration: { threadId, resume },
  };
};

/**
The drafts of the last mounted chat. The chat mounts twice when the entry page is slow: in the loading shell
(`ShellFallback`), then in `AppShell`, which replaces it. What was typed meanwhile must survive that.
*/
type Interrupted = ReturnType<typeof interruptedQuestion>;
const carried: { store: null | Store; interrupted: Interrupted | null } = {
  store: null,
  interrupted: null,
};

/** For tests: each starts with no drafts. */
export const forgetCarriedDrafts = (): void => {
  carried.store = null;
  carried.interrupted = null;
};

/** The carried drafts, or new ones for another owner. A different page is a page change: the login migration ends. */
const carriedOrInitial = (owner: null | number, page: string): Store => {
  const store = carried.store;
  if (store?.owner !== owner) {
    return initial(owner, page);
  }
  return store.page === page
    ? store
    : { ...store, page, revision: store.revision + 1, migration: null };
};

/**
What «Новый чат» takes from the draft of the thread on screen: its text and a quote of the notes. A quote of
an answer is checked against its own thread, so it stays there, as do a failed question and its error.
*/
const splitCarried = (old: Draft): null | { readonly fresh: Draft; readonly left: Draft } => {
  const isAnswerQuote = old.quote?.messageId !== undefined;
  const quote = isAnswerQuote ? null : old.quote;
  if (quote === null && old.text === "") {
    return null;
  }
  return {
    fresh: { ...empty, text: old.text, quote },
    left: { ...old, text: "", quote: isAnswerQuote ? old.quote : null },
  };
};

const leaveThread = (
  prev: Store,
  newChat: null | { carryFrom: string | undefined; page: string },
): Store => {
  const next = { ...prev, revision: prev.revision + 1, migration: null };
  if (newChat === null) {
    return next;
  }
  const freshKey = scope(newChat.page, null);
  const cleared = changeDraft(next, freshKey, empty);
  if (newChat.carryFrom === undefined) {
    return cleared;
  }
  const fromKey = scope(prev.page, newChat.carryFrom);
  const old = prev.drafts.get(fromKey);
  const carried = old === undefined ? null : splitCarried(old);
  return carried === null
    ? cleared
    : changeDraft(changeDraft(cleared, fromKey, carried.left), freshKey, carried.fresh);
};

const useDraftStore = (page: string, owner: null | number) => {
  const [interrupted, setInterrupted] = useState(() => carried.interrupted);
  const [store, setStore] = useState(() => carriedOrInitial(owner, page));
  useEffect(() => {
    carried.store = store;
    carried.interrupted = interrupted;
  }, [store, interrupted]);
  if (store.owner !== owner) {
    setStore(initial(owner, page));
  } else if (
    owner !== null &&
    interrupted?.owner === owner &&
    readStoredAuth().user?.id === owner
  ) {
    const current = store.drafts.get(interrupted.key) ?? empty;
    const { message } = interrupted;
    const recovered = isEmpty(current)
      ? { ...current, text: message.contentTex, quote: message.quote }
      : { ...current, unsent: message };
    setStore(changeDraft(store, interrupted.key, recovered));
    setInterrupted(null);
  } else if (store.page !== page) {
    setStore({ ...store, page, revision: store.revision + 1, migration: null });
  }

  return { owner, store, setStore, interrupted, setInterrupted };
};

const updateUnconfirmedFor =
  ({ owner, setStore }: ReturnType<typeof useDraftStore>, key: string) =>
  (requestId: string, message?: UnsentQuestion) => {
    setStore((prev) => {
      if (prev.owner !== owner || (message === undefined && !prev.unconfirmed.has(key))) {
        return prev;
      }
      return {
        ...prev,
        unconfirmed: updateUnconfirmed(prev.unconfirmed, key, { requestId, message }),
      };
    });
  };

const draftForThread = (state: ReturnType<typeof useDraftStore>, target: DraftScope) => {
  const { owner, store, setStore, interrupted, setInterrupted } = state;
  const { key, threadId } = target;
  const draft = store.drafts.get(key) ?? empty;
  const update = (apply: (current: Draft) => Draft) => {
    setStore((prev) =>
      prev.owner === owner ? changeDraft(prev, key, apply(prev.drafts.get(key) ?? empty)) : prev,
    );
  };
  return {
    ...draft,
    draftError:
      draft.draftError ??
      (owner === null && interrupted !== null
        ? "Вход завершился. Войди в прежний аккаунт, чтобы вернуться к вопросу."
        : null),
    rememberInterrupted: (args: SendArgs) => {
      if (owner !== null) {
        setInterrupted(interruptedQuestion(owner, key, args));
      }
    },
    unconfirmed: store.unconfirmed.get(key) ?? [],
    updateUnconfirmed: updateUnconfirmedFor(state, key),
    invalidateAnswerQuote: (quote: ChatQuote) => {
      update((current) =>
        current.quote === quote
          ? {
              ...current,
              quote: null,
              draftError: "Ответ изменился. Выдели фрагмент для цитаты заново.",
            }
          : current,
      );
    },
    setDraft: (text: string) => {
      setStore((prev) => {
        if (prev.owner !== owner) {
          return prev;
        }
        const destination = assignedInputKey(prev, store, key);
        const current = prev.drafts.get(destination) ?? empty;
        return changeDraft(prev, destination, { ...current, text, draftError: null });
      });
    },
    setQuote: (quote: ChatQuote | null) => {
      update((current) => ({ ...current, quote, draftError: null }));
    },
    setUnsent: (unsent: null | UnsentQuestion) => {
      update((current) =>
        unsent === null && typeof current.unsent?.errorMessage === "string"
          ? current
          : { ...current, unsent },
      );
    },
    rejectQuote: (message: UnsentQuestion) => {
      update((current) => rejectQuote(current, message));
    },
    editUnsent: () => {
      update(editUnsent);
    },
    restoreRejectedDraft: (text: string, quote: ChatQuote | null) => {
      update((current) => (isEmpty(current) ? { ...current, text, quote } : current));
    },
    assignThread: (id: string) => {
      if (threadId !== null) {
        return;
      }
      setStore((prev) => (prev.owner === owner ? assignThread(prev, target, id) : prev));
    },
    onLogin: (account: ChatUser) => {
      if (owner !== null) {
        return;
      }
      setStore((prev) => migrateGuestDraft(prev, account, { ...target, revision: store.revision }));
    },
  };
};

export const useComposerDrafts = (page: string, user: ChatUser | null) => {
  const state = useDraftStore(page, user?.id ?? null);
  const { store, setStore } = state;
  return {
    forThread: (threadId: null | string, draftPage = page) =>
      draftForThread(state, { key: scope(draftPage, threadId), page: draftPage, threadId }),
    migration: store.migration,
    clearResume: () => {
      setStore((prev) =>
        prev.migration === null
          ? prev
          : { ...prev, migration: { ...prev.migration, resume: null } },
      );
    },
    /** `carryFrom`: the new chat takes the text and quote of that thread's draft, which is removed. */
    leaveThread: (isNewChat: boolean, carryFrom?: string, newPage = page) => {
      setStore((prev) => leaveThread(prev, isNewChat ? { carryFrom, page: newPage } : null));
    },
  };
};
