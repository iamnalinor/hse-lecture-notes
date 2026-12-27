import { useCallback, useEffect, useRef } from "react";

import type { ChatMessage } from "#web/domain/chat/model.ts";

import { fetchChatThread, type ThreadResponse } from "#web/api/chat/client.ts";
import { readStoredAuth } from "#web/api/chat/storage.ts";
import { asError } from "#web/domain/failure.ts";

import type { ThreadRequest } from "./thread-request.ts";

import { shownThread } from "./shown-threads.ts";
import { useApplyPage } from "./use-apply-page.ts";
import { useEarlierMessages } from "./use-earlier-messages.ts";
import { type PageState, usePageState } from "./use-page-state.ts";
import { useRunStatusPoller } from "./use-run-status.ts";
import { useThreadHistory } from "./use-thread-history.ts";

/**
`superseded`: a newer load took over, so this one's outcome is not the reader's concern. An `Error` is why the
thread did not load.
*/
export type ThreadLoadResult = "loaded" | "superseded" | Error;

const readThread = async (threadId?: null | string): Promise<Error | ThreadResponse> => {
  try {
    return (await fetchChatThread(threadId)) ?? new Error("Chat session changed");
  } catch (error) {
    return asError(error);
  }
};

type PageRestore = {
  preferredThreadId: null | string | undefined;
  pageKey: string;
  isOpen: boolean;
  isConfigured: boolean;
  requestRef: React.RefObject<number>;
  invalidateLoad: () => void;
  showThread: (request: ThreadRequest) => Promise<ThreadLoadResult>;
};
const usePageRestore = (options: PageRestore) => {
  const {
    pageKey,
    isOpen,
    isConfigured,
    requestRef,
    showThread,
    invalidateLoad,
    preferredThreadId,
  } = options;
  const isLoadedRef = useRef(false);
  useEffect(() => {
    if (!isOpen || !isConfigured || isLoadedRef.current || readStoredAuth().browserToken === null) {
      return;
    }
    const generation = requestRef.current;
    const restore = async () => {
      if (generation !== requestRef.current) {
        return;
      }
      const shown = shownThread(pageKey);
      const isVisitStart = preferredThreadId === undefined && shown === undefined;
      const status = await showThread({
        // `null` is a choice too: the reader was in a new chat.
        id: preferredThreadId === undefined ? (shown ?? null) : preferredThreadId,
        isVisitStart,
      });
      if (status === "loaded" && generation + 1 === requestRef.current) {
        isLoadedRef.current = true;
      }
    };
    queueMicrotask(() => void restore());
    // A thread the reader opened from history in the meantime is theirs: closing the panel does not
    // take it away.
    const isOnlyRestoring = () => requestRef.current <= generation + 1;
    return () => {
      if (isOnlyRestoring()) {
        invalidateLoad();
      }
    };
  }, [invalidateLoad, isConfigured, isOpen, pageKey, preferredThreadId, requestRef, showThread]);
  useEffect(() => invalidateLoad, [invalidateLoad]);
};

/**
A load the reader waits for: it is a skeleton while under way and a retryable failure when it ends
unavailable. Opening a thread from history leaves the current one at once: its messages, run and
cursor are dropped (a run in it goes on at the server and shows up again when the reader returns),
so the new thread, even one that fails to load, never inherits a stream that is no longer attached.
*/
const useThreadView = (
  loadThread: (request: ThreadRequest) => Promise<ThreadLoadResult>,
  page: PageState,
  setCursor: ReturnType<typeof useEarlierMessages>["setCursor"],
) => {
  const { setActiveThreadId, setMessages, setIsStreaming, setPollRunId, setThreadFailure } = page;
  const requestedRef = useRef<ThreadRequest>({ id: null, isVisitStart: false });
  const showThread = useCallback(
    async (request: ThreadRequest): Promise<ThreadLoadResult> => {
      requestedRef.current = request;
      const result = await loadThread(request);
      if (result !== "superseded") {
        setThreadFailure(result === "loaded" ? null : result);
      }
      return result;
    },
    [loadThread, setThreadFailure],
  );
  const retryThread = useCallback(() => {
    void showThread(requestedRef.current);
  }, [showThread]);
  const openThread = useCallback(
    (threadId: string): void => {
      setActiveThreadId(threadId);
      setMessages([]);
      setCursor(null);
      setIsStreaming(false);
      setPollRunId(null);
      void showThread({ id: threadId, isVisitStart: false });
    },
    [setActiveThreadId, setCursor, setIsStreaming, setMessages, setPollRunId, showThread],
  );
  return { showThread, retryThread, openThread };
};

const useThreadRequests = (
  page: PageState,
  history: ReturnType<typeof useThreadHistory>,
  earlier: ReturnType<typeof useEarlierMessages>,
) => {
  const { setCursor, cancelEarlier } = earlier;
  const { setIsThreadLoading, setThreadFailure } = page;
  const requestRef = useRef(0);
  const listOnlyRequestRef = useRef<null | number>(null);
  const { mergeList } = history;
  const invalidateLoad = useCallback(() => {
    requestRef.current += 1;
    cancelEarlier();
    setIsThreadLoading(false);
    setThreadFailure(null);
  }, [cancelEarlier, setIsThreadLoading, setThreadFailure]);
  const applyPage = useApplyPage(page, history, setCursor);
  const loadThread = useCallback(
    async (target: ThreadRequest, isBackground = false): Promise<ThreadLoadResult> => {
      const request = ++requestRef.current;
      cancelEarlier();
      setIsThreadLoading(!isBackground);
      setThreadFailure(null);
      const data = await readThread(target.id);
      if (request !== requestRef.current) {
        if (
          !(data instanceof Error) &&
          listOnlyRequestRef.current === request &&
          requestRef.current === request + 1
        ) {
          mergeList(data);
        }
        return "superseded";
      }
      setIsThreadLoading(false);
      if (data instanceof Error) {
        return data;
      }
      applyPage(data, target, isBackground);
      return "loaded";
    },
    [applyPage, cancelEarlier, mergeList, setIsThreadLoading, setThreadFailure],
  );
  const startFresh = () => {
    listOnlyRequestRef.current = requestRef.current;
    invalidateLoad();
    setCursor(null);
  };
  return { requestRef, loadThread, invalidateLoad, startFresh };
};

type ThreadStateOptions = {
  readonly isOpen: boolean;
  readonly isConfigured: boolean;
  readonly pageKey: string;
  readonly preferredThreadId: null | string | undefined;
  /** Every thread the server returns, also one the reader is not shown. */
  readonly onHistory: (messages: readonly ChatMessage[]) => void;
};
export const useThreadState = ({
  isOpen,
  isConfigured,
  pageKey,
  preferredThreadId,
  onHistory,
}: ThreadStateOptions) => {
  const history = useThreadHistory();
  const page = usePageState({ pageKey, isConfigured, onHistory });
  const earlier = useEarlierMessages(page.setMessages);
  const { requestRef, loadThread, invalidateLoad, startFresh } = useThreadRequests(
    page,
    history,
    earlier,
  );
  const { showThread, retryThread, openThread } = useThreadView(
    loadThread,
    page,
    earlier.setCursor,
  );
  useEffect(() => {
    if (!isOpen || !page.isThreadFailed) {
      return;
    }
    globalThis.addEventListener("online", retryThread);
    return () => {
      globalThis.removeEventListener("online", retryThread);
    };
  }, [isOpen, page.isThreadFailed, retryThread]);
  useRunStatusPoller({
    runId: page.isThreadLoading ? null : page.pollRunId,
    threadId: page.activeThreadId,
    loadThread,
  });
  usePageRestore({
    preferredThreadId,
    pageKey,
    isOpen: isOpen && !page.isStreaming,
    isConfigured,
    requestRef,
    invalidateLoad,
    showThread,
  });
  return {
    ...page,
    ...history,
    loadThread,
    openThread,
    retryThread,
    canStop: page.isStreaming && page.pollRunId === null,
    invalidateLoad: startFresh,
    earlierStatus: earlier.status,
    earlierError: earlier.error,
    hasEarlier: page.activeThreadId !== null && earlier.cursor !== null,
    loadEarlier: () => earlier.load(page.activeThreadId),
  };
};
