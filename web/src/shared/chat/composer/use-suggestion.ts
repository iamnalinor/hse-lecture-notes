import { useState } from "react";

import { parseChatSuggestion } from "#web/domain/chat/model.ts";

import type { ChatContextValue } from "../session/types.ts";

import { useChat } from "../session/context.tsx";

const resolveSuggestion = (chat: ChatContextValue): null | string => {
  if (
    chat.draft !== "" ||
    chat.quote !== null ||
    chat.isStreaming ||
    chat.isThreadLoading ||
    chat.isThreadFailed
  ) {
    return null;
  }
  const last = chat.messages.at(-1);
  return last?.role === "assistant" && last.status === "done"
    ? parseChatSuggestion(last.suggestion)
    : null;
};

export const useComposerSuggestion = () => {
  const chat = useChat();
  const last = chat.messages.at(-1);
  const scope = `${chat.user?.id ?? "guest"}:${chat.activeThreadId ?? "new"}`;
  const key = last === undefined ? "" : `${scope}:${last.id}:${last.runId ?? ""}`;
  /** Suggestions the reader has taken; one that was only shown stays on offer. */
  const [used, setUsed] = useState<readonly string[]>([]);
  return {
    suggestion: used.includes(key) ? null : resolveSuggestion(chat),
    consume: () => {
      setUsed((previous) => [...previous, key]);
    },
  };
};
