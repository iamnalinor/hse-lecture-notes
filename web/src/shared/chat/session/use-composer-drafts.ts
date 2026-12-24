import { useCallback, useEffect, useState } from "react";

import type { ChatDocContext, ChatMessage, ChatQuote, ChatUser } from "#web/domain/chat/model.ts";

import { readStoredAuth } from "#web/api/chat/storage.ts";

import type { SendArgs, StartedTurn, UnsentQuestion } from "../stream/types.ts";

import { loadDrafts, loadInterrupted, saveDrafts, saveInterrupted } from "./draft-storage.ts";
import {
  addSelection,
  addText,
  addUnconfirmed,
  assignedInputKey,
  assignThread,
  changeDraft,
  claimGuestDrafts,
  confirmFrom,
  type Draft,
  draftKey,
  draftOf,
  emptyStore,
  leaveThread,
  quotePageOf,
  type Store,
} from "./draft-store.ts";
import {
  editQuestion,
  refuseTurn,
  rejectQuestion,
  returnInterrupted,
  returnToComposer,
  startTurn,
} from "./question-store.ts";

const useDraftStore = (owner: null | number) => {
  const [interrupted, setInterrupted] = useState(loadInterrupted);
  const [store, setStore] = useState(() => loadDrafts(owner));
  /** The account just left: a session may expire in the same render as its last change. */
  const [left, setLeft] = useState<null | Store>(null);
  useEffect(() => {
    if (left !== null) {
      saveDrafts(left);
    }
  }, [left]);
  useEffect(() => {
    saveDrafts(store);
    saveInterrupted(interrupted);
  }, [store, interrupted]);
  if (store.owner !== owner) {
    const saved = loadDrafts(owner);
    setLeft(store);
    setStore({ ...saved, revision: saved.revision + 1, isChosen: false, migration: null });
  } else if (
    owner !== null &&
    interrupted?.owner === owner &&
    readStoredAuth().user?.id === owner
  ) {
    setStore(returnInterrupted(store, interrupted));
    setInterrupted(null);
  }

  // Stable: loading the history depends on it.
  const confirmHistory = useCallback(
    (history: readonly ChatMessage[]) => {
      setStore((prev) => (prev.owner === owner ? confirmFrom(prev, history) : prev));
    },
    [owner],
  );

  return { owner, store, setStore, interrupted, setInterrupted, confirmFrom: confirmHistory };
};

type ChangeStore = (apply: (current: Store) => Store) => void;

/** What happens to a question between the composer and the server. */
const questionActions = (change: ChangeStore, key: string) => ({
  startTurn: (turn: StartedTurn) => {
    change((prev) => startTurn(prev, key, turn));
  },
  refuseTurn: (requestId: string, message: UnsentQuestion) => {
    change((prev) => refuseTurn(prev, key, { requestId, message }));
  },
  rejectQuestion: (message: UnsentQuestion) => {
    change((prev) => rejectQuestion(prev, key, message));
  },
  restoreRejectedDraft: ({ text, quote, docContext }: SendArgs, requestId: string) => {
    change((prev) => returnToComposer(prev, key, { requestId, text, quote, docContext }));
  },
  editQuestion: (id: string) => {
    change((prev) => editQuestion(prev, key, id));
  },
  updateUnconfirmed: (requestId: string, message?: UnsentQuestion) => {
    change((prev) => addUnconfirmed(prev, key, { requestId, message }));
  },
});

const draftForThread = (state: ReturnType<typeof useDraftStore>, threadId: null | string) => {
  const { owner, store, setStore, interrupted, setInterrupted } = state;
  const key = draftKey(threadId);
  const draft = draftOf(store, key);
  const change: ChangeStore = (apply) => {
    setStore((prev) => (prev.owner === owner ? apply(prev) : prev));
  };
  const update = (apply: (current: Draft) => Draft) => {
    change((prev) => changeDraft(prev, key, apply(draftOf(prev, key))));
  };
  return {
    ...questionActions(change, key),
    confirmFrom: state.confirmFrom,
    ...draft,
    draftError:
      draft.draftError ??
      (owner === null && interrupted !== null
        ? "Вход завершился. Войди в прежний аккаунт, чтобы вернуться к вопросу."
        : null),
    rememberInterrupted: (requestId: string, isRepeat: boolean) => {
      if (owner !== null) {
        setInterrupted({ owner, key, requestId, isRepeat });
      }
    },
    unconfirmed: store.unconfirmed.get(key) ?? [],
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
      change((prev) => {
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
    /** The panel was closed: the reader does not see the draft the selection joins. */
    addSelection: (quote: ChatQuote, page: ChatDocContext) => {
      change((prev) => addSelection(prev, key, { quote, page }));
    },
    clearQuote: () => {
      update((current) => ({ ...current, quote: null, quotePage: null, draftError: null }));
    },
    assignThread: (id: string) => {
      if (threadId !== null) {
        return;
      }
      change((prev) => assignThread(prev, id));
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
    thread: { preferredThreadId: store.migration?.threadId, onHistory: state.confirmFrom },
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
