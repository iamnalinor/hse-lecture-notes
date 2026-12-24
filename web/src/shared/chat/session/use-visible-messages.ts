import { useEffect } from "react";

import type { ChatMessage } from "#web/domain/chat/model.ts";

import type { useComposerDrafts } from "./use-composer-drafts.ts";

type Composer = ReturnType<ReturnType<typeof useComposerDrafts>["forThread"]>;

export const useVisibleMessages = (
  composer: Composer,
  messages: readonly ChatMessage[],
): readonly ChatMessage[] => {
  const { unconfirmed, unsent, confirmRequests } = composer;
  useEffect(() => {
    const ids = messages.map((message) => message.clientRequestId).filter((id) => id !== undefined);
    if (ids.length > 0) {
      confirmRequests(new Set(ids));
    }
  }, [confirmRequests, messages]);
  const pendingMessages = unconfirmed.filter((pending) =>
    messages.every(
      (message) =>
        message.pendingRequestId !== pending.pendingRequestId &&
        message.clientRequestId !== pending.pendingRequestId,
    ),
  );
  return unsent === null && pendingMessages.length === 0
    ? messages
    : [...pendingMessages, ...messages, ...(unsent === null ? [] : [unsent])];
};
