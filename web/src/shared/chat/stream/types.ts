import type {
  ChatBlock,
  ChatDegraded,
  ChatDocContext,
  ChatMessage,
  ChatQuote,
  ChatThreadSummary,
} from "#web/domain/chat/model.ts";

import type { AllowanceSetters } from "./allowance.ts";

export type UnsentQuestion = ChatMessage & { readonly threadId: null | string };

export type StreamStateSetters = AllowanceSetters & {
  /** Takes the limit the server named in a refusal; the allowance itself stands. */
  readonly correctQuestionLimit: (limit: number) => void;
  readonly setBlock: (block: ChatBlock | null) => void;
  readonly setDegraded: (degraded: ChatDegraded) => void;
  readonly rememberInterrupted: (args: SendArgs) => void;
  readonly updateUnconfirmed: (requestId: string, message?: UnsentQuestion) => void;
  readonly rejectQuote: (message: UnsentQuestion) => void;
  readonly restoreRejectedDraft: (text: string, quote: ChatQuote | null) => void;
  readonly setUnsent: (message: null | UnsentQuestion) => void;
  readonly setPollRunId: (id: null | string) => void;
  readonly setActiveThreadId: (id: null | string) => void;
  readonly setDraft: (text: string) => void;
  readonly setIsStreaming: (isStreaming: boolean) => void;
  readonly setMessages: (updater: (prev: readonly ChatMessage[]) => readonly ChatMessage[]) => void;
  readonly setQuote: (quote: ChatQuote | null) => void;
  readonly setThreads: (
    updater: (prev: readonly ChatThreadSummary[]) => readonly ChatThreadSummary[],
  ) => void;
};

export type SendArgs = {
  readonly clientRequestId?: string;
  readonly keepDraft?: boolean;
  readonly activeThreadId: null | string;
  readonly docContext: ChatDocContext;
  readonly quote: ChatQuote | null;
  readonly retryMessage?: ChatMessage;
  readonly text: string;
};
