import type { ChatDocContext, ChatMessage, ChatQuote } from "#web/domain/chat/model.ts";

import type { UnsentQuestion } from "../stream/types.ts";

import { makeUserMsg } from "../stream/helpers.ts";

export type Draft = {
  readonly text: string;
  readonly quote: ChatQuote | null;
  /** The page a quote of the notes is from: the server checks the quote against it, wherever the reader is now. */
  readonly quotePage: ChatDocContext | null;
  readonly draftError: null | string;
  readonly unsent: null | UnsentQuestion;
};

/**
Everything not yet sent, by thread. The thread on screen is one for the whole site, so its composer is too:
no key here may depend on the page.
*/
export type Store = {
  readonly owner: null | number;
  /** Changes when the reader leaves a thread: what was started in the old one must not act on the new one. */
  readonly revision: number;
  readonly assignment: null | { readonly from: string; readonly to: string };
  readonly drafts: ReadonlyMap<string, Draft>;
  /** The reader chose the thread on screen, even if they typed nothing in it. */
  readonly isChosen: boolean;
  /**
  Every question from the moment it leaves the composer until the server confirms it. With an error message the
  server has refused it for good (or it is a set-aside draft): it is edited, not repeated.
  */
  readonly unconfirmed: ReadonlyMap<string, readonly UnsentQuestion[]>;
  readonly migration: null | { threadId: null | string; resume: null | UnsentQuestion };
};

export const emptyDraft: Draft = {
  text: "",
  quote: null,
  quotePage: null,
  unsent: null,
  draftError: null,
};

export const emptyStore = (owner: null | number): Store => ({
  owner,
  revision: 0,
  isChosen: false,
  assignment: null,
  drafts: new Map(),
  unconfirmed: new Map(),
  migration: null,
});

export const draftKey = (threadId: null | string): string => threadId ?? "";

export const draftOf = (store: Store, key: string): Draft => store.drafts.get(key) ?? emptyDraft;

export const changeDraft = (store: Store, key: string, draft: Draft): Store => {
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
  const { migration } = store;
  const isEditingMigratedDraft = migration !== null && key === draftKey(migration.threadId);
  return {
    ...store,
    drafts,
    migration: isEditingMigratedDraft ? { ...migration, resume: null } : migration,
  };
};

export const hasNoInput = (draft: Draft): boolean => draft.quote === null && draft.text === "";

/** A quote of an answer belongs to its thread, not to a page. */
export const quotePageOf = (
  quote: ChatQuote | null,
  page: ChatDocContext,
): ChatDocContext | null => (quote === null || quote.messageId !== undefined ? null : page);

const withQuestions = (store: Store, key: string, questions: readonly UnsentQuestion[]): Store => {
  const unconfirmed = new Map(store.unconfirmed);
  if (questions.length === 0) {
    unconfirmed.delete(key);
  } else {
    unconfirmed.set(key, questions);
  }
  return { ...store, unconfirmed };
};

export const addUnconfirmed = (
  store: Store,
  key: string,
  change: { readonly requestId: string; readonly message?: undefined | UnsentQuestion },
): Store => {
  const { requestId, message } = change;
  const questions = store.unconfirmed.get(key);
  if (message === undefined && questions === undefined) {
    return store;
  }
  const others = (questions ?? []).filter((item) => item.pendingRequestId !== requestId);
  return withQuestions(store, key, message === undefined ? others : [...others, message]);
};

/** The history holds these questions: they are confirmed, whichever chat they were sent from. */
export const confirmFrom = (store: Store, history: readonly ChatMessage[]): Store => {
  const requestIds = new Set(history.map((message) => message.clientRequestId));
  let next = store;
  for (const [key, questions] of store.unconfirmed) {
    const left = questions.filter(
      ({ pendingRequestId: id }) => typeof id !== "string" || !requestIds.has(id),
    );
    if (left.length < questions.length) {
      next = withQuestions(next, key, left);
    }
  }
  return next;
};

/** A composer holds one unsent question: the one it had is filed with the unconfirmed, never overwritten. */
export const archiveUnsent = (store: Store, key: string): Store => {
  const draft = draftOf(store, key);
  const { unsent } = draft;
  if (unsent === null) {
    return store;
  }
  const requestId = unsent.pendingRequestId ?? unsent.id;
  const message = { ...unsent, pendingRequestId: requestId };
  return addUnconfirmed(changeDraft(store, key, { ...draft, unsent: null }), key, {
    requestId,
    message,
  });
};

/** The server named the new chat: its draft follows. */
export const assignThread = (store: Store, id: string): Store => {
  const from = draftKey(null);
  const pending = store.drafts.get(from);
  const assigned = { ...store, assignment: { from, to: id } };
  if (pending === undefined) {
    return assigned;
  }
  const unsent = pending.unsent === null ? null : { ...pending.unsent, threadId: id };
  return changeDraft(changeDraft(assigned, from, emptyDraft), id, { ...pending, unsent });
};

/** Input queued just as meta arrives can still use the previous render's composer. */
export const assignedInputKey = (prev: Store, rendered: Store, key: string): string => {
  const { assignment } = prev;
  return assignment?.from === key &&
    assignment !== rendered.assignment &&
    prev.revision === rendered.revision
    ? assignment.to
    : key;
};

/** Two drafts meet in one composer: both texts stay. */
const mergeDrafts = (current: Draft, added: Draft): Draft => ({
  text: [current.text, added.text].filter((text) => text !== "").join("\n"),
  ...(added.quote === null
    ? { quote: current.quote, quotePage: current.quotePage }
    : { quote: added.quote, quotePage: added.quotePage }),
  draftError: added.draftError ?? current.draftError,
  unsent: added.unsent ?? current.unsent,
});

export const addText = (current: Draft, text: string): Draft =>
  mergeDrafts({ ...current, draftError: null }, { ...emptyDraft, text });

/** The input of a composer as a question of its own, to edit later: nothing of it has been sent. */
export const setAside = (draft: Draft, key: string): UnsentQuestion => {
  const page = draft.quotePage ?? { course: "", docId: "" };
  const question = makeUserMsg(draft.text, draft.quote, page);
  return {
    ...question,
    errorMessage: "Черновик отложен.",
    pendingRequestId: question.id,
    status: "error",
    threadId: key === "" ? null : key,
  };
};

/** A composer holds one quote: of two drafts that both have one, the older is set aside to edit later. */
const mergeInto = (store: Store, key: string, added: Draft): Store => {
  const current = draftOf(store, key);
  if (current.quote === null || added.quote === null) {
    return changeDraft(store, key, mergeDrafts(current, added));
  }
  const message = setAside(current, key);
  return changeDraft(
    addUnconfirmed(store, key, { requestId: message.id, message }),
    key,
    mergeDrafts({ ...current, text: "", quote: null, quotePage: null }, added),
  );
};

type Selected = Pick<Draft, "quote" | "quotePage">;

/** Lectures repeat phrases and section names, so the page counts too. */
const sourceOf = ({ quote, quotePage }: Selected): string =>
  JSON.stringify([
    quote?.tex,
    quote?.blockId,
    quote?.sectionId,
    quote?.messageId,
    quotePage?.course,
    quotePage?.docId,
  ]);

/** A question typed about another quote is set aside with it; a quote without a question is replaced. */
export const addSelection = (
  store: Store,
  key: string,
  { quote, page }: { readonly quote: ChatQuote; readonly page: ChatDocContext },
): Store => {
  const current = { ...draftOf(store, key), draftError: null };
  const selected = { quote, quotePage: quotePageOf(quote, page) };
  return current.text === "" || sourceOf(current) === sourceOf(selected)
    ? changeDraft(store, key, { ...current, ...selected })
    : mergeInto(changeDraft(store, key, current), key, { ...emptyDraft, ...selected });
};

const mergeGuest = (guest: Store, account: Store): Store => {
  let merged: Store = { ...account, migration: null };
  for (const [key, questions] of guest.unconfirmed) {
    merged = withQuestions(merged, key, [...(merged.unconfirmed.get(key) ?? []), ...questions]);
  }
  for (const [key, draft] of guest.drafts) {
    merged = draft.unsent === null ? merged : archiveUnsent(merged, key);
    merged = mergeInto(merged, key, draft);
  }
  return merged;
};

/**
An explicit login: the account takes over the guest's threads, so every draft goes with them. `resume` is the
question the login interrupted, unless the reader has moved to another thread since (`revision`).
*/
export const claimGuestDrafts = (
  guest: Store,
  account: Store,
  asked: { readonly threadId: null | string; readonly revision: number },
): Store => {
  const claimed = mergeGuest(guest, account);
  const key = draftKey(asked.threadId);
  const isGuestThread =
    asked.threadId !== null ||
    guest.isChosen ||
    guest.drafts.has(key) ||
    guest.unconfirmed.has(key);
  if (!isGuestThread || guest.revision !== asked.revision) {
    return claimed;
  }
  const draft = draftOf(guest, key);
  const resume = hasNoInput(draft) && draft.unsent?.errorMessage === null ? draft.unsent : null;
  return { ...claimed, migration: { threadId: asked.threadId, resume } };
};

/**
Leaves the thread on screen. With `carryFrom` («Новый чат») its text and its quote of the notes move to the new
chat. A quote of an answer is checked against its own thread, so it stays there, as do a failed question and
its error.
*/
export const leaveThread = (prev: Store, carryFrom?: string): Store => {
  const next = { ...prev, revision: prev.revision + 1, isChosen: true, migration: null };
  if (carryFrom === undefined) {
    return next;
  }
  const old = draftOf(prev, carryFrom);
  const isAnswerQuote = old.quote?.messageId !== undefined;
  const moved: Draft = {
    ...emptyDraft,
    text: old.text,
    ...(!isAnswerQuote && { quote: old.quote, quotePage: old.quotePage }),
  };
  const left: Draft = {
    ...old,
    text: "",
    ...(!isAnswerQuote && { quote: null, quotePage: null }),
  };
  const fresh = draftKey(null);
  return mergeInto(changeDraft(next, carryFrom, left), fresh, moved);
};
