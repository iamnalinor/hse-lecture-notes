import type { SendArgs, StartedTurn, UnsentQuestion } from "../stream/types.ts";

import {
  addUnconfirmed,
  archiveUnsent,
  changeDraft,
  type Draft,
  draftKey,
  draftOf,
  hasNoInput,
  quotePageOf,
  setAside,
  type Store,
} from "./draft-store.ts";

/** Swaps the unsent question with what is in the composer. */
const editUnsent = (current: Draft, key: string): Draft => {
  const { unsent } = current;
  if (unsent === null) {
    return current;
  }
  return {
    text: unsent.contentTex,
    quote: unsent.quote,
    quotePage: quotePageOf(unsent.quote, unsent.page),
    draftError: null,
    unsent: hasNoInput(current) ? null : setAside(current, key),
  };
};

/** Takes the question `id` into the composer; what was typed there takes its place. */
export const editQuestion = (store: Store, key: string, id: string): Store => {
  const draft = draftOf(store, key);
  if (draft.unsent?.id === id) {
    return changeDraft(store, key, editUnsent(draft, key));
  }
  const question = store.unconfirmed.get(key)?.find((item) => item.id === id);
  const requestId = question?.pendingRequestId;
  if (question === undefined || typeof requestId !== "string") {
    return store;
  }
  const { unsent: replaced, ...composer } = editUnsent({ ...draft, unsent: question }, key);
  return changeDraft(
    addUnconfirmed(store, key, { requestId, message: replaced ?? undefined }),
    key,
    { ...composer, unsent: draft.unsent },
  );
};

export const startTurn = (store: Store, key: string, turn: StartedTurn): Store => {
  const draft = draftOf(store, key);
  let next = store;
  // With an error message the question waits for an edit, not for a repeat: it stays by the composer.
  if (draft.unsent?.errorMessage === null && turn.unsent !== "keep") {
    next =
      turn.unsent === "sent"
        ? changeDraft(store, key, { ...draft, unsent: null })
        : archiveUnsent(store, key);
  }
  const requestId = turn.question?.pendingRequestId;
  return typeof requestId === "string"
    ? addUnconfirmed(next, key, { requestId, message: turn.question })
    : next;
};

export const refuseTurn = (
  store: Store,
  key: string,
  { requestId, message }: { readonly requestId: string; readonly message: UnsentQuestion },
): Store => {
  const next = archiveUnsent(addUnconfirmed(store, key, { requestId }), key);
  return changeDraft(next, key, { ...draftOf(next, key), unsent: message });
};

/** The question returns to the chat it names, which is not always the one it was asked in. */
export const rejectQuestion = (store: Store, message: UnsentQuestion): Store => {
  const key = draftKey(message.threadId);
  const current = draftOf(store, key);
  const draftError = message.errorMessage;
  if (hasNoInput(current)) {
    return changeDraft(store, key, {
      ...current,
      text: message.contentTex,
      quote: message.quote,
      quotePage: quotePageOf(message.quote, message.page),
      draftError,
    });
  }
  if (message.contentTex === "" && message.quote === null) {
    return changeDraft(store, key, { ...current, draftError });
  }
  const next = archiveUnsent(store, key);
  return changeDraft(next, key, { ...draftOf(next, key), unsent: message, draftError });
};

/** Moves the question back into the composer; over what is typed there it stays filed. */
export const returnToComposer = (
  store: Store,
  key: string,
  {
    requestId,
    text,
    quote,
    docContext,
  }: Pick<SendArgs, "docContext" | "quote" | "text"> & { readonly requestId: string },
): Store => {
  const current = draftOf(store, key);
  return hasNoInput(current)
    ? changeDraft(addUnconfirmed(store, key, { requestId }), key, {
        ...current,
        text,
        quote,
        quotePage: quotePageOf(quote, docContext),
      })
    : store;
};

export type Interrupted = {
  readonly owner: number;
  readonly key: string;
  readonly requestId: string;
  /** The first attempt may have reached the server: the question keeps its id and waits for a retry. */
  readonly isRepeat: boolean;
};

export const returnInterrupted = (
  store: Store,
  { key, requestId, isRepeat }: Interrupted,
): Store => {
  const question = store.unconfirmed.get(key)?.find((item) => item.pendingRequestId === requestId);
  return question === undefined || isRepeat
    ? store
    : returnToComposer(store, key, {
        requestId,
        text: question.contentTex,
        quote: question.quote,
        docContext: question.page,
      });
};
