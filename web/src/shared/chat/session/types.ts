import type {
  ChatBlock,
  ChatDegraded,
  ChatDocContext,
  ChatMessage,
  ChatQuote,
  ChatThreadSummary,
  ChatTier,
  ChatUser,
} from "#web/domain/chat/model.ts";

import type { CodeLoginDialogState } from "./use-code-login.ts";

export type ChatContextValue = {
  readonly contextLimited?: boolean;
  readonly activeThreadId: null | string;
  readonly block: ChatBlock | null;
  readonly cancelTurnstile: () => void;
  readonly canStop: boolean;
  readonly clearBlock: () => void;
  readonly clearQuote: () => void;
  readonly close: () => void;
  readonly degraded: ChatDegraded;
  readonly docContext: ChatDocContext;
  readonly draft: string;
  readonly draftError: null | string;
  readonly readingSource: boolean;
  readonly closeForSource: () => void;
  readonly isCheckingBrowser: boolean;
  readonly isConfigured: boolean;
  readonly checkingLogin?: boolean;
  readonly verificationError?: null | string;
  readonly isLoginBusy: boolean;
  readonly loginError: null | string;
  readonly codeLogin?: CodeLoginDialogState | null;
  readonly codeLoginError?: null | string;
  readonly clearCodeLoginStatus?: () => void;
  readonly closeCodeLogin?: () => void;
  readonly retryCodeLogin?: () => Promise<void>;
  readonly submitLoginCode?: (code: string) => Promise<void>;
  readonly maxQuestionChars: number;
  readonly isOpen: boolean;
  readonly isStreaming: boolean;
  /** The thread on screen did not load: no messages, nothing to send into, only a retry or a way out. */
  readonly isThreadFailed: boolean;
  /** Why it did not. */
  readonly threadFailure: Error | null;
  readonly isThreadLoading: boolean;
  readonly login: () => Promise<void>;
  readonly messages: readonly ChatMessage[];
  readonly newChat: () => void;
  readonly openWithQuote: (quote: ChatQuote) => void;
  readonly quote: ChatQuote | null;
  readonly rateLimitUntil: number;
  readonly retryMessage: (assistantMsgId: string) => Promise<void>;
  readonly retryThread: () => void;
  readonly selectThread: (threadId: string) => void;
  readonly send: (overrideText?: string) => Promise<void>;
  readonly setDraft: (value: string) => void;
  readonly stop: () => void;
  readonly switchAccount: () => Promise<void>;
  /** The technical reason of the last failure, meant for `earlierStatus: "error"`. */
  readonly earlierError: null | string;
  readonly earlierStatus: "error" | "idle" | "loading";
  readonly hasEarlier: boolean;
  readonly loadEarlier: () => Promise<void>;
  readonly loadMore: () => Promise<void>;
  readonly hasMore: boolean;
  /** The technical reason the next page of the history did not load. */
  readonly moreError: null | string;
  readonly isLoadingMore: boolean;
  readonly threads: readonly ChatThreadSummary[];
  readonly tier: ChatTier;
  readonly toggle: () => void;
  readonly turnstileOpen: boolean;
  readonly user: ChatUser | null;
};
