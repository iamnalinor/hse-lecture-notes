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
