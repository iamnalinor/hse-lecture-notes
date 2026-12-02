import { useEffect } from "react";

import { fetchChatRunStatus } from "#web/api/chat/client.ts";
import { nextRunPollDelayMs } from "#web/domain/chat/model.ts";

type PollTarget = {
  readonly runId: null | string;
  readonly threadId: null | string;
  readonly loadThread: (threadId: null | string, isBackground: boolean) => Promise<unknown>;
};

export const useRunStatusPoller = ({ runId, threadId, loadThread }: PollTarget): void => {
  useEffect(() => {
    if (runId === null) {
      return;
    }
    let isActive = true;
    let attempt = 0;
    let timer: ReturnType<typeof globalThis.setTimeout>;
    const tick = async (): Promise<void> => {
      if (!document.hidden) {
        try {
          const status = await fetchChatRunStatus(runId);
          if (
            isActive &&
            status !== null &&
            (status === "refresh-history" || status.status !== "running")
          ) {
            await loadThread(threadId, true);
          }
        } catch {
          // A temporary connection error leaves the saved run eligible for the next poll.
        }
      }
      if (isActive) {
        timer = globalThis.setTimeout(() => void tick(), nextRunPollDelayMs(++attempt));
      }
    };
    timer = globalThis.setTimeout(() => void tick(), nextRunPollDelayMs(0));
    return () => {
      isActive = false;
      globalThis.clearTimeout(timer);
    };
  }, [loadThread, runId, threadId]);
};
