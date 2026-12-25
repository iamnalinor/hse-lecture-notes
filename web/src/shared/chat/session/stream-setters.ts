import type { StreamStateSetters } from "../stream/types.ts";
import type { useComposerDrafts } from "./use-composer-drafts.ts";
import type { useChatAuthState } from "./use-state.ts";
import type { useThreadState } from "./use-thread-state.ts";

export const streamSetters = (
  auth: ReturnType<typeof useChatAuthState>,
  composer: ReturnType<ReturnType<typeof useComposerDrafts>["forThread"]>,
  thr: ReturnType<typeof useThreadState>,
): StreamStateSetters => {
  return {
    rememberInterrupted: composer.rememberInterrupted,
    startTurn: composer.startTurn,
    fileQuestion: composer.fileQuestion,
    dropQuestion: composer.dropQuestion,
    postponeQuestion: composer.postponeQuestion,
    rejectQuestion: composer.rejectQuestion,
    returnToComposer: composer.returnToComposer,
    setPollRunId: thr.setPollRunId,
    setActiveThreadId: (id) => {
      if (id !== null) {
        composer.assignThread(id);
      }
      thr.setActiveThreadId(id);
    },
    correctQuestionLimit: auth.correctQuestionLimit,
    setBlock: auth.setBlock,
    setDegraded: auth.setDegraded,
    setQuestionLimit: auth.setQuestionLimit,
    setDraft: composer.setDraft,
    setIsStreaming: thr.setIsStreaming,
    setMessages: thr.setMessages,
    clearQuote: composer.clearQuote,
    setThreads: thr.setThreads,
    setTier: auth.setTier,
    setUser: auth.setUser,
  };
};
