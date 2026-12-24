import type { useThreadState } from "./use-thread-state.ts";

/** What leaving the thread on screen needs: stop following its stream, switch the composer to another draft. */
export type ThreadLeaving = {
  readonly detach: () => void;
  readonly leaveThread: (carryFrom?: string) => void;
  readonly thr: ReturnType<typeof useThreadState>;
};

export const detachThread = (a: Omit<ThreadLeaving, "thr">, carryFrom?: string): void => {
  a.detach();
  a.leaveThread(carryFrom);
};

/**
Leaves the thread on screen for an empty one: stream, run, messages and the page's saved thread are dropped.
With `isCarryingDraft` the unsent draft (text, quote) of the thread on screen moves to the new one; without
it stays with its thread. What the reader typed in the new chat before is kept either way.
*/
export const startNewThread = (a: ThreadLeaving, isCarryingDraft = false): void => {
  const { thr } = a;
  detachThread(a, isCarryingDraft ? (thr.activeThreadId ?? undefined) : undefined);
  thr.invalidateLoad();
  thr.setPollRunId(null);
  thr.setIsStreaming(false);
  thr.setActiveThreadId(null);
  thr.setMessages([]);
};

export const isContextLimited = (thr: ThreadLeaving["thr"]): boolean =>
  thr.threads.find((thread) => thread.id === thr.activeThreadId)?.contextLimited === true;

export const isShownAndLoaded = (thr: ThreadLeaving["thr"], threadId: string): boolean =>
  thr.activeThreadId === threadId && !thr.isThreadLoading && !thr.isThreadFailed;
