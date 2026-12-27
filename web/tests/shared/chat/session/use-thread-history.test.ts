import { act, renderHook } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import type { ChatThreadSummary } from "#web/domain/chat/model.ts";

import { fetchChatThread, type ThreadResponse } from "#web/api/chat/client.ts";
import { useThreadHistory } from "#web/shared/chat/session/use-thread-history.ts";

vi.mock("#web/api/chat/client.ts", () => ({ fetchChatThread: vi.fn() }));

const summary = (id: string, updatedAt: number, title = id): ChatThreadSummary => ({
  id,
  title,
  updatedAt,
});

const page = (threads: readonly ChatThreadSummary[], hasMore: boolean): ThreadResponse => ({
  hasMore,
  requestedThreadMissing: false,
  thread: null,
  threads,
});

it.each([false, true])(
  "keeps pagination after merging an earlier request with hasMore=%s",
  async (hasMore) => {
    vi.mocked(fetchChatThread).mockReset();
    const first = summary("first", 20);
    const older = summary("older", 10);
    const { result } = renderHook(useThreadHistory);
    act(() => {
      result.current.replacePage(page([first], true));
    });
    vi.mocked(fetchChatThread).mockResolvedValueOnce(page([older], hasMore));
    await act(() => result.current.loadMore());

    act(() => {
      result.current.mergeList(page([first], true));
    });
    expect(result.current.hasMore).toBe(hasMore);
    vi.mocked(fetchChatThread).mockResolvedValueOnce(page([], false));
    await act(() => result.current.loadMore());
    expect(fetchChatThread).toHaveBeenCalledTimes(hasMore ? 2 : 1);
    expect(fetchChatThread).toHaveBeenLastCalledWith(null, hasMore ? older : first);
  },
);

it("orders merged history by recency and retains newer local summaries", () => {
  const local = summary("local", 50);
  const streamed = summary("streamed", 40, "Свежий локальный заголовок");
  const refreshed = summary("updated", 30, "Свежий заголовок сервера");
  const newer = summary("new", 30);
  const older = summary("older", 5);
  const { result } = renderHook(useThreadHistory);
  act(() => {
    result.current.setThreads([local, streamed, summary("updated", 10), older]);
    result.current.mergeList(page([refreshed, newer, summary("streamed", 20)], true));
  });

  expect(result.current.threads).toEqual([local, streamed, refreshed, newer, older]);
  expect(result.current.hasMore).toBe(true);
});

it("keeps the opened pages and their cursor when the first page is read again", async () => {
  vi.mocked(fetchChatThread).mockReset();
  const first = summary("first", 20);
  const older = summary("older", 10);
  const { result } = renderHook(useThreadHistory);
  act(() => {
    result.current.replacePage(page([first], true));
  });
  vi.mocked(fetchChatThread).mockResolvedValueOnce(page([older], true));
  await act(() => result.current.loadMore());
  const refreshed = summary("first", 20, "Новый заголовок");
  act(() => {
    result.current.refreshPage(page([refreshed], true));
  });
  expect(result.current.threads).toEqual([refreshed, older]);
  vi.mocked(fetchChatThread).mockResolvedValueOnce(page([], false));
  await act(() => result.current.loadMore());
  expect(fetchChatThread).toHaveBeenLastCalledWith(null, older);
});

it("takes the context limit of the open thread from the thread itself", () => {
  const { result } = renderHook(useThreadHistory);
  const listed = { ...summary("open", 20), contextLimited: false };
  act(() => {
    result.current.replacePage({
      ...page([listed], false),
      thread: { ...listed, contextLimited: true, createdAt: 1, messages: [] },
    });
  });
  expect(result.current.threads).toEqual([{ ...listed, contextLimited: true }]);
});

it("names the reason the next page did not load", async () => {
  const { result } = renderHook(useThreadHistory);
  act(() => {
    result.current.replacePage(page([summary("first", 20)], true));
  });
  vi.mocked(fetchChatThread).mockRejectedValueOnce(new Error("HTTP 503"));
  await act(() => result.current.loadMore());
  expect(result.current.moreError).toBe("HTTP 503");
});

it("fills the gap between a refreshed list and an exhausted page even with the old chat selected", async () => {
  const first = summary("1", 1);
  const latest = summary("3", 3);
  const middle = summary("2", 2);
  const { result } = renderHook(useThreadHistory);
  act(() => {
    result.current.replacePage(page([first], false));
    result.current.refreshPage({
      ...page([latest], true),
      thread: { ...first, createdAt: 1, messages: [] },
    });
  });
  expect(result.current.hasMore).toBe(true);
  vi.mocked(fetchChatThread).mockResolvedValueOnce(page([middle, first], false));
  await act(() => result.current.loadMore());
  expect(fetchChatThread).toHaveBeenLastCalledWith(null, latest);
  expect(result.current.threads).toEqual([latest, middle, first]);
  expect(result.current.hasMore).toBe(false);
});

it.each(["refreshPage", "mergeList"] as const)(
  "fills a gap when a known thread moves to the top via %s",
  async (refresh) => {
    const first = summary("A", 1);
    const latest = summary("A", 3);
    const middle = summary("B", 2);
    const { result } = renderHook(useThreadHistory);
    act(() => {
      result.current.replacePage(page([first], false));
      result.current.setThreads([latest]);
      result.current[refresh](page([latest], true));
    });
    expect(result.current.hasMore).toBe(true);
    vi.mocked(fetchChatThread).mockResolvedValueOnce(page([middle], false));
    await act(() => result.current.loadMore());
    expect(fetchChatThread).toHaveBeenLastCalledWith(null, latest);
    expect(result.current.threads).toEqual([latest, middle]);
    expect(result.current.hasMore).toBe(false);
  },
);
