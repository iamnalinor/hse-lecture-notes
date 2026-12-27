import { useCallback, useEffect, useRef } from "react";

import type { ThreadResponse } from "#web/api/chat/client.ts";
import type { ChatMessage } from "#web/domain/chat/model.ts";

import type { ThreadRequest } from "./thread-request.ts";
import type { useEarlierMessages } from "./use-earlier-messages.ts";
import type { PageState } from "./use-page-state.ts";
import type { useThreadHistory } from "./use-thread-history.ts";

type Messages = readonly ChatMessage[];

const runningId = (items: Messages) => {
  const last = items.at(-1);
  return last?.role === "assistant" && last.status === "running" ? last.runId : null;
};

const selectThread = (data: ThreadResponse, { id, isVisitStart }: ThreadRequest) => {
  const latest = data.thread;
  const latestRun = latest === null ? null : runningId(latest.messages);
  const isAnswering = isVisitStart && id === null && latestRun !== null;
  const selected = latest !== null && (isAnswering || latest.id === id) ? latest : null;
  const items = selected?.messages ?? [];
  return { selected, items, run: runningId(items) };
};

/**
The page of a thread already on screen, read again in the background, holds only its latest messages: what the
reader opened above them stays.
*/
const earlierThan = (page: Messages, shown: Messages): Messages => {
  const start = shown.findIndex((message) => message.id === page[0]?.id);
  return start > 0 ? shown.slice(0, start) : [];
};

/** Puts a loaded page on screen: the thread, its history list and whether a run is still going. */
export const useApplyPage = (
  page: PageState,
  { replacePage, refreshPage }: ReturnType<typeof useThreadHistory>,
  setCursor: ReturnType<typeof useEarlierMessages>["setCursor"],
) => {
  const { setActiveThreadId, setMessages, setIsStreaming, setPollRunId, onHistory } = page;
  // Read when a page arrives: loading must not depend on the messages, which change with every delta.
  const shownRef = useRef(page.messages);
  useEffect(() => {
    shownRef.current = page.messages;
  }, [page.messages]);
  return useCallback(
    (data: ThreadResponse, request: ThreadRequest, isBackground: boolean) => {
      onHistory(data.thread?.messages ?? []);
      const { selected, items, run } = selectThread(data, request);
      const earlier = isBackground ? earlierThan(items, shownRef.current) : [];
      (isBackground ? refreshPage : replacePage)({ ...data, thread: selected });
      setActiveThreadId(selected?.id ?? null);
      setMessages([...earlier, ...items]);
      if (earlier.length === 0) {
        setCursor(selected?.beforeSeq ?? null);
      }
      setIsStreaming(run !== null);
      setPollRunId(run);
    },
    [
      onHistory,
      refreshPage,
      replacePage,
      setActiveThreadId,
      setCursor,
      setMessages,
      setIsStreaming,
      setPollRunId,
    ],
  );
};
