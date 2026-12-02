import type { Dispatch, SetStateAction } from "react";

import type { ChatDocContext, ChatMessage, ChatQuote } from "#web/domain/chat/model.ts";

import { cancelActiveTurnstile } from "#web/api/chat/widgets.ts";

import type { ChatContextValue } from "./types.ts";
import type { useSourceReturn } from "./use-source-return.ts";
import type { useChatAuthState, useTelegramAuthActions } from "./use-state.ts";
import type { useThreadState } from "./use-thread-state.ts";

import { detachThread, isContextLimited, isShownAndLoaded, startNewThread } from "./new-thread.ts";

type BuildCtxArgs = Pick<
  ChatContextValue,
  "login" | "retryMessage" | "send" | "setDraft" | "stop"
> & {
  readonly messages: readonly ChatMessage[];
  readonly leaveThread: (isNewChat: boolean, carryFrom?: string) => void;
  readonly detach: () => void;
  /** Quote into the new chat the closed panel opens on (the draft of the page's «no thread yet»). */
  readonly setFreshQuote: (value: ChatQuote) => void;
  readonly auth: ReturnType<typeof useChatAuthState>;
  readonly docContext: ChatDocContext;
  readonly source: ReturnType<typeof useSourceReturn>;
  readonly draft: string;
  readonly draftError: null | string;
  readonly isCheckingBrowser: boolean;
  readonly isConfigured: boolean;
  readonly isOpen: boolean;
  readonly quote: ChatQuote | null;
  readonly setIsOpen: Dispatch<SetStateAction<boolean>>;
  readonly setQuote: (value: ChatQuote | null) => void;
  readonly tgAuth: ReturnType<typeof useTelegramAuthActions>;
  readonly thr: ReturnType<typeof useThreadState>;
  readonly turnstileOpen: boolean;
};

const openWithQuote = (a: BuildCtxArgs, quote: ChatQuote): void => {
  const isNewDocument = a.source.page !== a.source.readerPage && quote.messageId === undefined;
  if (isNewDocument || !a.isOpen) {
    a.source.endVisit();
    startNewThread(a);
    a.setFreshQuote(quote);
  } else {
    a.setQuote(quote);
  }
  a.setIsOpen(true);
};

export const buildContextValue = (a: BuildCtxArgs): ChatContextValue => ({
  activeThreadId: a.thr.activeThreadId,
  contextLimited: isContextLimited(a.thr),
  block: a.auth.block,
  cancelTurnstile: cancelActiveTurnstile,
  canStop: a.thr.canStop,
  clearBlock: () => {
    a.auth.setBlock(null);
  },
  clearQuote: () => {
    a.setQuote(null);
  },
  close: () => {
    a.setIsOpen(false);
  },
  closeForSource: () => {
    a.source.retainForSource();
    a.setIsOpen(false);
  },
  readingSource: a.source.readingSource,
  draftError: a.draftError,
  degraded: a.auth.degraded,
  maxQuestionChars: a.auth.maxQuestionChars,
  docContext: a.docContext,
  draft: a.draft,
  isCheckingBrowser: a.isCheckingBrowser,
  isConfigured: a.isConfigured,
  ...a.tgAuth,
  login: a.login,
  switchAccount: a.login,
  isOpen: a.isOpen,
  isStreaming: a.thr.isStreaming,
  isThreadFailed: a.thr.isThreadFailed,
  isThreadLoading: a.thr.isThreadLoading,
  messages: a.messages,
  newChat: () => {
    a.source.endVisit();
    startNewThread(a, true);
  },
  openWithQuote: (quote) => {
    openWithQuote(a, quote);
  },
  quote: a.quote,
  rateLimitUntil: a.auth.rateLimitUntil,
  retryMessage: a.retryMessage,
  retryThread: a.thr.retryThread,
  selectThread: (threadId: string) => {
    if (isShownAndLoaded(a.thr, threadId)) {
      return;
    }
    a.source.endVisit();
    detachThread(a, false);
    a.thr.openThread(threadId);
  },
  send: a.send,
  setDraft: a.setDraft,
  stop: a.stop,
  threads: a.thr.threads,
  earlierStatus: a.thr.earlierStatus,
  hasEarlier: a.thr.hasEarlier,
  loadEarlier: a.thr.loadEarlier,
  loadMore: a.thr.loadMore,
  moreError: a.thr.moreError,
  hasMore: a.thr.hasMore,
  isLoadingMore: a.thr.isLoadingMore,
  tier: a.auth.tier,
  toggle: () => {
    a.setIsOpen((prev) => !prev);
  },
  turnstileOpen: a.turnstileOpen,
  user: a.auth.user,
});
