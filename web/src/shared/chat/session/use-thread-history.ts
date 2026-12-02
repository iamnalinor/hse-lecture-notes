import { useCallback, useRef, useState } from "react";

import type { ChatThreadSummary } from "#web/domain/chat/model.ts";

import { fetchChatThread, type ThreadResponse } from "#web/api/chat/client.ts";

const appendThreads = (
  previous: readonly ChatThreadSummary[],
  page: readonly ChatThreadSummary[],
) => {
  const seen = new Set(previous.map((item) => item.id));
  return [...previous, ...page.filter((item) => !seen.has(item.id))];
};

const mergeThreads = (
  previous: readonly ChatThreadSummary[],
  current: readonly ChatThreadSummary[],
): readonly ChatThreadSummary[] => {
  const byId = new Map(previous.map((thread) => [thread.id, thread]));
  for (const thread of current) {
    const saved = byId.get(thread.id);
    if (saved === undefined || saved.updatedAt <= thread.updatedAt) {
      byId.set(thread.id, thread);
    }
  }
  return [...byId.values()].toSorted((a, b) =>
    a.updatedAt === b.updatedAt
      ? Number(b.id > a.id) - Number(a.id > b.id)
      : b.updatedAt - a.updatedAt,
  );
};

const pageCursor = (page: ThreadResponse): ChatThreadSummary | null =>
  page.hasMore === true ? (page.threads.at(-1) ?? null) : null;

export const useThreadHistory = () => {
  const [threads, setThreads] = useState<readonly ChatThreadSummary[]>([]);
  // undefined means no server list has arrived yet, null means pagination is exhausted.
  const [before, setBefore] = useState<ChatThreadSummary | null | undefined>();
  const [status, setStatus] = useState<"error" | "idle" | "loading">("idle");
  const generationRef = useRef(0);
  const replacePage = useCallback((page: ThreadResponse) => {
    generationRef.current += 1;
    setStatus("idle");
    const selected = page.thread;
    const hasSelected = page.threads.some((item) => item.id === selected?.id);
    setThreads(hasSelected || selected === null ? page.threads : [...page.threads, selected]);
    setBefore(pageCursor(page));
  }, []);
  const mergeList = useCallback((page: ThreadResponse) => {
    setThreads((previous) => mergeThreads(previous, page.threads));
    setBefore((previous) => (previous === undefined ? pageCursor(page) : previous));
  }, []);
  const hasMore = before !== undefined && before !== null;
  const loadMore = async (): Promise<void> => {
    if (status === "loading" || !hasMore) {
      return;
    }
    const request = ++generationRef.current;
    setStatus("loading");
    try {
      const page = await fetchChatThread(null, before);
      if (page === null) {
        throw new Error("History unavailable");
      }
      if (request !== generationRef.current) {
        return;
      }
      setThreads((prev) => appendThreads(prev, page.threads));
      setBefore(pageCursor(page));
      setStatus("idle");
    } catch {
      if (request === generationRef.current) {
        setStatus("error");
      }
    }
  };
  return {
    threads,
    setThreads,
    replacePage,
    mergeList,
    loadMore,
    moreError: status === "error",
    hasMore,
    isLoadingMore: status === "loading",
  };
};
