import { useEffect, useState } from "react";

import type { ChatDocContext, ChatQuote, ChatUser } from "#web/domain/chat/model.ts";

import { readStoredAuth } from "#web/api/chat/storage.ts";

import type { SendArgs, UnsentQuestion } from "../stream/types.ts";

import { loadDrafts, saveDrafts } from "./draft-storage.ts";
import {
  addText,
  addUnconfirmed,
  assignedInputKey,
  assignThread,
  changeDraft,
  claimGuestDrafts,
  type Draft,
  draftKey,
  draftOf,
  editUnsent,
  emptyStore,
  hasNoInput,
  leaveThread,
  quotePageOf,
  rejectQuote,
} from "./draft-store.ts";
import { interruptedQuestion } from "./question-recovery.ts";

type Interrupted = ReturnType<typeof interruptedQuestion>;
/** The question an expired session interrupted; it waits for its account across the remount of the chat. */
const carried: { interrupted: Interrupted | null } = { interrupted: null };

/** For tests: each starts without one. */
export const forgetInterruptedQuestion = (): void => {
  carried.interrupted = null;
};

const useDraftStore = (owner: null | number) => {
  const [interrupted, setInterrupted] = useState(() => carried.interrupted);
  const [store, setStore] = useState(() => loadDrafts(owner));
  useEffect(() => {
    saveDrafts(store);
    carried.interrupted = interrupted;
  }, [store, interrupted]);
  if (store.owner !== owner) {
    const saved = loadDrafts(owner);
    setStore({ ...saved, revision: saved.revision + 1, migration: null });
  } else if (
    owner !== null &&
    interrupted?.owner === owner &&
    readStoredAuth().user?.id === owner
  ) {
    const current = draftOf(store, interrupted.key);
    const { message } = interrupted;
    const recovered = hasNoInput(current)
      ? {
          ...current,
          text: message.contentTex,
          quote: message.quote,
          quotePage: quotePageOf(message.quote, message.page),
        }
      : { ...current, unsent: message };
    setStore(changeDraft(store, interrupted.key, recovered));
    setInterrupted(null);
  }

  return { owner, store, setStore, interrupted, setInterrupted };
};

type UpdateDraft = (apply: (current: Draft) => Draft) => void;

/** What happens to a question the server did not take. */
const unsentActions = (update: UpdateDraft) => ({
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
  restoreRejectedDraft: ({ text, quote, docContext }: SendArgs) => {
    update((current) =>
      hasNoInput(current)
        ? { ...current, text, quote, quotePage: quotePageOf(quote, docContext) }
        : current,
    );
  },
});

const draftForThread = (state: ReturnType<typeof useDraftStore>, threadId: null | string) => {
  const { owner, store, setStore, interrupted, setInterrupted } = state;
  const key = draftKey(threadId);
  const draft = draftOf(store, key);
  const update: UpdateDraft = (apply) => {
    setStore((prev) =>
      prev.owner === owner ? changeDraft(prev, key, apply(draftOf(prev, key))) : prev,
    );
  };
  return {
    ...unsentActions(update),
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
    updateUnconfirmed: (requestId: string, message?: UnsentQuestion) => {
      setStore((prev) =>
        prev.owner === owner ? addUnconfirmed(prev, key, { requestId, message }) : prev,
      );
    },
    invalidateAnswerQuote: (quote: ChatQuote) => {
      update((current) =>
        current.quote === quote
          ? {
              ...current,
              quote: null,
              quotePage: null,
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
        return changeDraft(prev, destination, {
          ...draftOf(prev, destination),
          text,
          draftError: null,
        });
      });
    },
    addText: (text: string) => {
      update((current) => addText(current, text));
    },
    setQuote: (quote: ChatQuote, page: ChatDocContext) => {
      const quotePage = quotePageOf(quote, page);
      update((current) => ({ ...current, quote, quotePage, draftError: null }));
    },
    clearQuote: () => {
      update((current) => ({ ...current, quote: null, quotePage: null, draftError: null }));
    },
    assignThread: (id: string) => {
      if (threadId !== null) {
        return;
      }
      setStore((prev) => (prev.owner === owner ? assignThread(prev, id) : prev));
    },
    onLogin: (account: ChatUser) => {
      if (owner !== null) {
        return;
      }
      const asked = { threadId, revision: store.revision };
      const own = loadDrafts(account.id);
      setStore((prev) => (prev.owner === null ? claimGuestDrafts(prev, own, asked) : prev));
      saveDrafts(emptyStore(null));
    },
  };
};

export const useComposerDrafts = (user: ChatUser | null) => {
  const state = useDraftStore(user?.id ?? null);
  const { store, setStore } = state;
  return {
    forThread: (threadId: null | string) => draftForThread(state, threadId),
    migration: store.migration,
    clearResume: () => {
      setStore((prev) =>
        prev.migration === null
          ? prev
          : { ...prev, migration: { ...prev.migration, resume: null } },
      );
    },
    /** `carryFrom`: the new chat takes over the text and quote of that thread's draft. */
    leaveThread: (carryFrom?: string) => {
      setStore((prev) => leaveThread(prev, carryFrom));
    },
  };
};
