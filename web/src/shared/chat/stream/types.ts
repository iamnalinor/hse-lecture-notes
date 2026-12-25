import type {
  ChatBlock,
  ChatDegraded,
  ChatDocContext,
  ChatMessage,
  ChatQuote,
  ChatThreadSummary,
  UnsentState,
} from "#web/domain/chat/model.ts";

import type { AllowanceSetters } from "./allowance.ts";

export type UnsentQuestion = ChatMessage & {
  readonly threadId: null | string;
  readonly unsent: UnsentState;
};

export type StartedTurn = {
  /** Absent for a retry of an answer: its question is in the history or filed already. */
  readonly question: undefined | UnsentQuestion;
  /** The unsent question sent again. */
  readonly repeated: undefined | UnsentQuestion;
};

/** What a refused question goes back with: not always the quote and the chat it was asked with. */
export type Refused = Pick<UnsentQuestion, "quote" | "threadId"> & { readonly reason: string };

export type StreamStateSetters = AllowanceSetters & {
  /** Takes the limit the server named in a refusal; the allowance itself stands. */
  readonly correctQuestionLimit: (limit: number) => void;
  readonly setBlock: (block: ChatBlock | null) => void;
  readonly setDegraded: (degraded: ChatDegraded) => void;
  /** The session expired while the question `requestId` was being sent: its account gets it back. */
  readonly rememberInterrupted: (requestId: string, isRepeat: boolean) => void;
  /** Files the question before it leaves the composer, so no failure or page load can lose it. */
  readonly startTurn: (turn: StartedTurn) => void;
  readonly fileQuestion: (question: UnsentQuestion) => void;
  /** The server has the question: the history holds it from now on. */
  readonly dropQuestion: (requestId: string) => void;
  /** The question was turned away for now and waits for a repeat, or for a login if it is resumable. */
  readonly postponeQuestion: (requestId: string, isResumable: boolean) => void;
  /** The server refused the question for good: it returns for an edit, with the reason by the composer. */
  readonly rejectQuestion: (requestId: string, refused: Refused) => void;
  /** Returns the question to an empty composer; otherwise it stays filed as unconfirmed. */
  readonly returnToComposer: (requestId: string) => void;
  readonly setPollRunId: (id: null | string) => void;
  readonly setActiveThreadId: (id: null | string) => void;
  readonly setDraft: (text: string) => void;
  readonly setIsStreaming: (isStreaming: boolean) => void;
  readonly setMessages: (updater: (prev: readonly ChatMessage[]) => readonly ChatMessage[]) => void;
  readonly clearQuote: () => void;
  readonly setThreads: (
    updater: (prev: readonly ChatThreadSummary[]) => readonly ChatThreadSummary[],
  ) => void;
};

export type SendArgs = {
  readonly activeThreadId: null | string;
  readonly docContext: ChatDocContext;
  readonly quote: ChatQuote | null;
  /** The unsent question to send again: the composer is left alone. */
  readonly repeated?: UnsentQuestion;
  readonly retryMessage?: ChatMessage;
  readonly text: string;
};
