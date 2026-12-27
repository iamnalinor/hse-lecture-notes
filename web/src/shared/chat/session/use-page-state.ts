import { useCallback, useState } from "react";

import type { ChatMessage } from "#web/domain/chat/model.ts";

import { readStoredAuth } from "#web/api/chat/storage.ts";

import { setShownThread, shownThread } from "./shown-threads.ts";

const hasIdentity = (isConfigured: boolean): boolean =>
  isConfigured && readStoredAuth().browserToken !== null;

type PageStateOptions = {
  readonly isConfigured: boolean;
  readonly pageKey: string;
  /** Every thread the server returns, also one the reader is not shown. */
  readonly onHistory: (messages: readonly ChatMessage[]) => void;
};

/** What the page shows of its chat: the thread, its messages and the run going in it. */
export const usePageState = ({ pageKey, isConfigured, onHistory }: PageStateOptions) => {
  const [threadId, setThreadId] = useState<null | string>(() =>
    hasIdentity(isConfigured) ? (shownThread(pageKey) ?? null) : null,
  );
  const [messages, setMessages] = useState<readonly ChatMessage[]>([]);
  const [isStreaming, setIsStreaming] = useState(false);
  const [isThreadLoading, setIsThreadLoading] = useState(() => hasIdentity(isConfigured));

  const [threadFailure, setThreadFailure] = useState<Error | null>(null);
  const [pollRunId, setPollRunId] = useState<null | string>(null);
  const setActiveThreadId = useCallback(
    (id: null | string) => {
      setShownThread(pageKey, id);
      setThreadId(id);
    },
    [pageKey],
  );
  return {
    onHistory,
    activeThreadId: threadId,
    setActiveThreadId,
    messages,
    setMessages,
    isStreaming,
    setIsStreaming,
    pollRunId,
    setPollRunId,
    isThreadLoading,
    setIsThreadLoading,
    isThreadFailed: threadFailure !== null,
    threadFailure,
    setThreadFailure,
  };
};

export type PageState = ReturnType<typeof usePageState>;
