import { useCallback, useEffect, useState } from "react";

import type { ChatDocContext, ChatMessage, ChatQuote, ChatUser } from "#web/domain/chat/model.ts";

import { readStoredAuth } from "#web/api/chat/storage.ts";

import type { Refused, StartedTurn, UnsentQuestion } from "../stream/types.ts";

import { loadDrafts, loadInterrupted, saveDrafts, saveInterrupted } from "./draft-storage.ts";
import {
  addSelection,
  addText,
  assignedInputKey,
  assignThread,
  changeDraft,
  claimGuestDrafts,
  type Draft,
  draftKey,
  draftOf,
  emptyStore,
  leaveThread,
  questionsOf,
  quotePageOf,
  type Store,
} from "./draft-store.ts";
import {
  confirmFrom,
  dropQuestion,
  editQuestion,
  fileQuestion,
  postponeQuestion,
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
    // A guest's drafts are saved by now, and a login has taken them.
    setLeft(store.owner === null ? null : store);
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

const questionActions = (change: ChangeStore, key: string) => ({
  startTurn: (turn: StartedTurn) => {
    change((prev) => startTurn(prev, key, turn));
  },
  fileQuestion: (question: UnsentQuestion) => {
    change((prev) => fileQuestion(prev, key, question));
  },
  dropQuestion: (requestId: string) => {
    change((prev) => dropQuestion(prev, key, requestId));
  },
  postponeQuestion: (requestId: string, isResumable: boolean) => {
    change((prev) => postponeQuestion(prev, key, { requestId, isResumable }));
  },
  rejectQuestion: (requestId: string, refused: Refused) => {
    change((prev) => rejectQuestion(prev, key, { ...refused, requestId }));
  },
  returnToComposer: (requestId: string) => {
    change((prev) => returnToComposer(prev, key, requestId));
  },
  editQuestion: (id: string) => {
    change((prev) => editQuestion(prev, key, id));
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
    questions: questionsOf(store, key),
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
      // From the saved drafts and back: the page's panel may have replaced the loading shell's during the login.
      const claimed = claimGuestDrafts(loadDrafts(null), loadDrafts(account.id), asked);
      saveDrafts(claimed);
      saveDrafts(emptyStore(null));
      setStore((prev) => (prev.owner === null ? claimed : prev));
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
