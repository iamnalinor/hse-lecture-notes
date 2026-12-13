import { useCallback, useEffect, useRef, useState } from "react";

import type { ChatMessage } from "#web/domain/chat/model.ts";

import { fetchChatThread, type ThreadResponse } from "#web/api/chat/client.ts";
import { readStoredAuth } from "#web/api/chat/storage.ts";

import { useEarlierMessages } from "./use-earlier-messages.ts";
import { useRunStatusPoller } from "./use-run-status.ts";
import { useThreadHistory } from "./use-thread-history.ts";

/** `superseded`: a newer load took over, so this one's outcome is not the reader's concern. */
export type ThreadLoadResult = "loaded" | "superseded" | "unavailable";

const readThread = async (threadId?: null | string): Promise<null | ThreadResponse> => {
  try {
    return await fetchChatThread(threadId);
  } catch {
    return null;
  }
};

/**
The thread each account has shown in this page load. The chat mounts twice when the entry page is slow (the
loading shell, then the page), and what the reader opened meanwhile stays on screen. A visit starts without
one: the chat opens on a new chat, not on the account's last thread.
*/
const shownThreads = new Map<string, null | string>();

/** For tests: each starts on a new chat. */
export const forgetShownThreads = (): void => {
  shownThreads.clear();
};

const hasIdentity = (isConfigured: boolean): boolean =>
  isConfigured && readStoredAuth().browserToken !== null;

const usePageState = (pageKey: string, isConfigured: boolean, isOpen: boolean) => {
  const [threadId, setThreadId] = useState<null | string>(() =>
    hasIdentity(isConfigured) ? (shownThreads.get(pageKey) ?? null) : null,
  );
  const [messages, setMessages] = useState<readonly ChatMessage[]>([]);
  const [isStreaming, setIsStreaming] = useState(false);
  const [isThreadLoading, setIsThreadLoading] = useState(() => hasIdentity(isConfigured));

  const [isThreadFailed, setIsThreadFailed] = useState(false);
  const [pollRunId, setPollRunId] = useState<null | string>(null);
  const [currentKey, setCurrentKey] = useState(pageKey);
  if (!isOpen && !isStreaming && currentKey !== pageKey) {
    setCurrentKey(pageKey);
    setThreadId(shownThreads.get(pageKey) ?? null);
    setMessages([]);
    setPollRunId(null);
    setIsThreadLoading(hasIdentity(isConfigured));
  }
  const setActiveThreadId = useCallback(
    (id: null | string) => {
      shownThreads.set(currentKey, id);
      setThreadId(id);
    },
    [currentKey],
  );
  return {
    currentKey,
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
    isThreadFailed,
    setIsThreadFailed,
  };
};

type PageRestore = {
  preferredThreadId: null | string | undefined;
  currentKey: string;
  isOpen: boolean;
  isConfigured: boolean;
  requestRef: React.RefObject<number>;
  invalidateLoad: () => void;
  showThread: (request: ThreadRequest) => Promise<ThreadLoadResult>;
};
const usePageRestore = (options: PageRestore) => {
  const {
    currentKey,
    isOpen,
    isConfigured,
    requestRef,
    showThread,
    invalidateLoad,
    preferredThreadId,
  } = options;
  const loadedPageRef = useRef<null | string>(null);
  useEffect(() => {
    loadedPageRef.current = null;
  }, [currentKey]);
  useEffect(() => {
    if (
      !isOpen ||
      !isConfigured ||
      loadedPageRef.current === currentKey ||
      readStoredAuth().browserToken === null
    ) {
      return;
    }
    const generation = requestRef.current;
    const restore = async () => {
      if (generation !== requestRef.current) {
        return;
      }
      const isVisitStart = preferredThreadId === undefined && !shownThreads.has(currentKey);
      const status = await showThread({
        id: preferredThreadId ?? shownThreads.get(currentKey) ?? null,
        isVisitStart,
      });
      if (status === "loaded" && generation + 1 === requestRef.current) {
        loadedPageRef.current = currentKey;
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
  }, [currentKey, invalidateLoad, isConfigured, isOpen, preferredThreadId, requestRef, showThread]);
  useEffect(() => invalidateLoad, [currentKey, invalidateLoad]);
};

const runningId = (items: readonly ChatMessage[]) => {
  const last = items.at(-1);
  return last?.role === "assistant" && last.status === "running" ? last.runId : null;
};

/** A thread to put on screen; `id: null` is the new chat. */
export type ThreadRequest = {
  readonly id: null | string;
  /**
  The first opening of a visit. The server names the account's latest thread in every answer, and while an
  answer in it is still running that thread takes the place of the new chat.
  */
  readonly isVisitStart: boolean;
};

const selectThread = (data: ThreadResponse, { id, isVisitStart }: ThreadRequest) => {
  const latest = data.thread;
  const latestRun = latest === null ? null : runningId(latest.messages);
  const isAnswering = isVisitStart && id === null && latestRun !== null;
  const selected = latest !== null && (isAnswering || latest.id === id) ? latest : null;
  const items = selected?.messages ?? [];
  return { selected, items, run: runningId(items) };
};

/** Puts a loaded page on screen: the thread, its history list and whether a run is still going. */
const useApplyPage = (
  page: ReturnType<typeof usePageState>,
  replacePage: ReturnType<typeof useThreadHistory>["replacePage"],
  setCursor: ReturnType<typeof useEarlierMessages>["setCursor"],
) => {
  const { setActiveThreadId, setMessages, setIsStreaming, setPollRunId } = page;
  return useCallback(
    (data: ThreadResponse, request: ThreadRequest) => {
      const { selected, items, run } = selectThread(data, request);
      replacePage({ ...data, thread: selected });
      setActiveThreadId(selected?.id ?? null);
      setMessages(items);
      setCursor(selected?.beforeSeq ?? null);
      setIsStreaming(run !== null);
      setPollRunId(run);
    },
    [replacePage, setActiveThreadId, setCursor, setMessages, setIsStreaming, setPollRunId],
  );
};

/**
A load the reader waits for: it is a skeleton while under way and a retryable failure when it ends
unavailable. Opening a thread from history leaves the current one at once: its messages, run and
cursor are dropped (a run in it goes on at the server and shows up again when the reader returns),
so the new thread, even one that fails to load, never inherits a stream that is no longer attached.
*/
const useThreadView = (
  loadThread: (request: ThreadRequest) => Promise<ThreadLoadResult>,
  page: ReturnType<typeof usePageState>,
  setCursor: ReturnType<typeof useEarlierMessages>["setCursor"],
) => {
  const { setActiveThreadId, setMessages, setIsStreaming, setPollRunId, setIsThreadFailed } = page;
  const requestedRef = useRef<ThreadRequest>({ id: null, isVisitStart: false });
  const showThread = useCallback(
    async (request: ThreadRequest): Promise<ThreadLoadResult> => {
      requestedRef.current = request;
      const result = await loadThread(request);
      if (result !== "superseded") {
        setIsThreadFailed(result === "unavailable");
      }
      return result;
    },
    [loadThread, setIsThreadFailed],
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
  page: ReturnType<typeof usePageState>,
  history: ReturnType<typeof useThreadHistory>,
  earlier: ReturnType<typeof useEarlierMessages>,
) => {
  const { setCursor, cancelEarlier } = earlier;
  const { setIsThreadLoading, setIsThreadFailed } = page;
  const requestRef = useRef(0);
  const listOnlyRequestRef = useRef<null | number>(null);
  const { mergeList } = history;
  const invalidateLoad = useCallback(() => {
    requestRef.current += 1;
    cancelEarlier();
    setIsThreadLoading(false);
    setIsThreadFailed(false);
  }, [cancelEarlier, setIsThreadFailed, setIsThreadLoading]);
  const applyPage = useApplyPage(page, history.replacePage, setCursor);
  const loadThread = useCallback(
    async (target: ThreadRequest, isBackground = false): Promise<ThreadLoadResult> => {
      const request = ++requestRef.current;
      cancelEarlier();
      setIsThreadLoading(!isBackground);
      setIsThreadFailed(false);
      const data = await readThread(target.id);
      if (request !== requestRef.current) {
        if (
          data !== null &&
          listOnlyRequestRef.current === request &&
          requestRef.current === request + 1
        ) {
          mergeList(data);
        }
        return "superseded";
      }
      setIsThreadLoading(false);
      if (data === null) {
        return "unavailable";
      }
      applyPage(data, target);
      return "loaded";
    },
    [applyPage, cancelEarlier, mergeList, setIsThreadFailed, setIsThreadLoading],
  );
  const startFresh = () => {
    listOnlyRequestRef.current = requestRef.current;
    invalidateLoad();
    setCursor(null);
  };
  return { requestRef, loadThread, invalidateLoad, startFresh };
};

type ThreadStateOptions = {
  readonly readingSource: boolean;
  readonly isOpen: boolean;
  readonly isConfigured: boolean;
  readonly pageKey: string;
  readonly preferredThreadId: null | string | undefined;
};
export const useThreadState = ({
  isOpen,
  isConfigured,
  pageKey,
  preferredThreadId,
  readingSource,
}: ThreadStateOptions) => {
  const history = useThreadHistory();
  const page = usePageState(pageKey, isConfigured, isOpen || readingSource);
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
    currentKey: page.currentKey,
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
    hasEarlier: page.activeThreadId !== null && earlier.cursor !== null,
    loadEarlier: () => earlier.load(page.activeThreadId),
  };
};
