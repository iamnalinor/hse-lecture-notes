import type { ChatMessage } from "#web/domain/chat/model.ts";

import type { StartedTurn, UnsentQuestion } from "../stream/types.ts";

import { requestIdOf } from "../stream/helpers.ts";
import {
  changeDraft,
  draftKey,
  draftOf,
  hasNoInput,
  questionsOf,
  quotePageOf,
  setAside,
  type Store,
  withQuestions,
} from "./draft-store.ts";

/** What happens to a question between the composer and the server. */

const withoutRequest = (
  questions: readonly UnsentQuestion[],
  requestId: string,
): readonly UnsentQuestion[] => questions.filter((item) => requestIdOf(item) !== requestId);

/** The question on its way joins the chat; the one it repeats gives up its place. */
export const startTurn = (
  store: Store,
  key: string,
  { question, repeated }: StartedTurn,
): Store => {
  const others = questionsOf(store, key)
    .filter((item) => item.id !== repeated?.id)
    .map((item) =>
      item.unsent.kind === "postponed"
        ? { ...item, unsent: { ...item.unsent, isLatest: false } }
        : item,
    );
  return withQuestions(store, key, question === undefined ? others : [...others, question]);
};

/** Files the question of a request, once however often the request is repeated. */
export const fileQuestion = (store: Store, key: string, question: UnsentQuestion): Store => {
  const requestId = requestIdOf(question);
  const questions = questionsOf(store, key);
  const others = requestId === undefined ? questions : withoutRequest(questions, requestId);
  return withQuestions(store, key, [...others, question]);
};

export const dropQuestion = (store: Store, key: string, requestId: string): Store =>
  withQuestions(store, key, withoutRequest(questionsOf(store, key), requestId));

/** The history holds these questions: they are confirmed, whichever chat they were sent from. */
export const confirmFrom = (store: Store, history: readonly ChatMessage[]): Store => {
  const confirmed = new Set(history.map((message) => message.clientRequestId));
  let next = store;
  for (const [key, questions] of store.questions) {
    const left = questions.filter((item) => {
      const requestId = requestIdOf(item);
      return requestId === undefined || !confirmed.has(requestId);
    });
    // An unchanged store does not render again: this runs with every piece of an answer.
    next = left.length < questions.length ? withQuestions(next, key, left) : next;
  }
  return next;
};

export const postponeQuestion = (store: Store, key: string, requestId: string): Store =>
  withQuestions(
    store,
    key,
    questionsOf(store, key).map((item) =>
      requestIdOf(item) === requestId
        ? { ...item, unsent: { kind: "postponed", isLatest: true } }
        : item,
    ),
  );

const intoComposer = (
  store: Store,
  key: string,
  { contentTex, quote, page }: UnsentQuestion,
): Store =>
  changeDraft(store, key, {
    text: contentTex,
    quote,
    quotePage: quotePageOf(quote, page),
    draftError: null,
  });

/** Takes the question `id` into the composer; what was typed there is set aside. */
export const editQuestion = (store: Store, key: string, id: string): Store => {
  const questions = questionsOf(store, key);
  const question = questions.find((item) => item.id === id);
  if (question === undefined) {
    return store;
  }
  const draft = draftOf(store, key);
  const others = questions.filter((item) => item !== question);
  const left = hasNoInput(draft) ? others : [...others, setAside(draft, key)];
  return intoComposer(withQuestions(store, key, left), key, question);
};

/**
The question returns for an edit to the chat it names, which is not always the one it was asked in: to an empty
composer, else to the chat itself.
*/
export const rejectQuestion = (
  store: Store,
  key: string,
  {
    requestId,
    question,
    reason,
  }: {
    readonly requestId: string;
    readonly question: UnsentQuestion;
    readonly reason: string;
  },
): Store => {
  const home = draftKey(question.threadId);
  const dropped = dropQuestion(store, key, requestId);
  let next = dropped;
  if (hasNoInput(draftOf(dropped, home))) {
    next = intoComposer(dropped, home, question);
  } else if (question.contentTex !== "" || question.quote !== null) {
    next = fileQuestion(dropped, home, question);
  }
  return changeDraft(next, home, { ...draftOf(next, home), draftError: reason });
};

/** Moves the question back into the composer; over what is typed there it stays filed. */
export const returnToComposer = (store: Store, key: string, requestId: string): Store => {
  const question = questionsOf(store, key).find((item) => requestIdOf(item) === requestId);
  return question === undefined || !hasNoInput(draftOf(store, key))
    ? store
    : intoComposer(dropQuestion(store, key, requestId), key, question);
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
): Store => (isRepeat ? store : returnToComposer(store, key, requestId));
