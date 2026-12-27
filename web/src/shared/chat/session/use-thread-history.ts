import { type SetStateAction, useCallback, useRef, useState } from "react";

import type { ChatThreadSummary } from "#web/domain/chat/model.ts";

import { fetchChatThread, type ThreadResponse } from "#web/api/chat/client.ts";
import { failureDetail } from "#web/domain/failure.ts";

const appendThreads = (
  previous: readonly ChatThreadSummary[],
  page: readonly ChatThreadSummary[],
) => {
  const seen = new Set(previous.map((item) => item.id));
  return [...previous, ...page.filter((item) => !seen.has(item.id))];
};

const byRecency = (a: ChatThreadSummary, b: ChatThreadSummary): number =>
  a.updatedAt === b.updatedAt
    ? Number(b.id > a.id) - Number(a.id > b.id)
    : b.updatedAt - a.updatedAt;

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
  return [...byId.values()].toSorted(byRecency);
};

const pageCursor = (page: ThreadResponse): ChatThreadSummary | null =>
  page.hasMore === true ? (page.threads.at(-1) ?? null) : null;

const readListPage = async (before: ChatThreadSummary): Promise<ThreadResponse> => {
  const page = await fetchChatThread(null, before);
  if (page === null) {
    throw new Error("Chat session changed");
  }
  return page;
};

/** The list with the thread read beside it, whose own summary is the fresher of the two. */
const listOf = ({ thread, threads }: ThreadResponse): readonly ChatThreadSummary[] => {
  if (thread === null) {
    return threads;
  }
  const { beforeSeq: _cursor, createdAt: _createdAt, messages: _messages, ...summary } = thread;
  return threads.some((item) => item.id === thread.id)
    ? threads.map((item) => (item.id === thread.id ? { ...item, ...summary } : item))
    : [...threads, summary];
};

export const useThreadHistory = () => {
  const [list, setList] = useState<{
    threads: readonly ChatThreadSummary[];
    // undefined until the first server list, null once pagination is exhausted.
    before: ChatThreadSummary | null | undefined;
  }>({ threads: [], before: undefined });
  const { threads, before } = list;
  const setThreads = useCallback((update: SetStateAction<readonly ChatThreadSummary[]>) => {
    setList((current) => ({
      ...current,
      threads: typeof update === "function" ? update(current.threads) : update,
    }));
  }, []);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [moreError, setMoreError] = useState<null | string>(null);
  const generationRef = useRef(0);
  const replacePage = useCallback((page: ThreadResponse) => {
    generationRef.current += 1;
    setIsLoadingMore(false);
    setMoreError(null);
    setList({ threads: listOf(page), before: pageCursor(page) });
  }, []);
  /** The first page read again in the background: the pages the reader opened below it stay. */
  const refreshPage = useCallback((page: ThreadResponse) => {
    setList((previous) => {
      const ids = new Set(previous.threads.map((thread) => thread.id));
      // The selected thread may be returned separately, outside the actual page.
      const hasOverlap = page.threads.some((thread) => ids.has(thread.id));
      return {
        threads: appendThreads(listOf(page), previous.threads).toSorted(byRecency),
        before: hasOverlap && previous.before !== undefined ? previous.before : pageCursor(page),
      };
    });
  }, []);
  const mergeList = useCallback((page: ThreadResponse) => {
    setList((previous) => ({
      threads: mergeThreads(previous.threads, page.threads),
      before: previous.before === undefined ? pageCursor(page) : previous.before,
    }));
  }, []);
  const hasMore = before !== undefined && before !== null;
  const loadMore = async (): Promise<void> => {
    if (isLoadingMore || !hasMore) {
      return;
    }
    const request = ++generationRef.current;
    setIsLoadingMore(true);
    setMoreError(null);
    try {
      const page = await readListPage(before);
      if (request !== generationRef.current) {
        return;
      }
      setList((prev) =>
        prev.before === before
          ? {
              threads: appendThreads(prev.threads, page.threads).toSorted(byRecency),
              before: pageCursor(page),
            }
          : prev,
      );
      setIsLoadingMore(false);
    } catch (error) {
      if (request === generationRef.current) {
        setIsLoadingMore(false);
        setMoreError(failureDetail(error));
      }
    }
  };
  return {
    threads,
    setThreads,
    replacePage,
    refreshPage,
    mergeList,
    loadMore,
    moreError,
    hasMore,
    isLoadingMore,
  };
};
