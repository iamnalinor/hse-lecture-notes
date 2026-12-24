import { useEffect } from "react";

import type { ChatMessage } from "#web/domain/chat/model.ts";

import type { useComposerDrafts } from "./use-composer-drafts.ts";

type Composer = ReturnType<ReturnType<typeof useComposerDrafts>["forThread"]>;

/** Each question stands where it was asked, never between another question and its answer. */
const insertByTime = (
  messages: readonly ChatMessage[],
  question: ChatMessage,
): readonly ChatMessage[] => {
  const next = messages.findIndex(
    (message) => message.role === "user" && message.createdAt > question.createdAt,
  );
  return next === -1 ? [...messages, question] : messages.toSpliced(next, 0, question);
};

export const useVisibleMessages = (
  composer: Composer,
  messages: readonly ChatMessage[],
): readonly ChatMessage[] => {
  const { unconfirmed, unsent, confirmFrom } = composer;
  useEffect(() => {
    confirmFrom(messages);
  }, [confirmFrom, messages]);
  const pendingMessages = unconfirmed.filter((pending) =>
    messages.every(
      (message) =>
        message.pendingRequestId !== pending.pendingRequestId &&
        message.clientRequestId !== pending.pendingRequestId,
    ),
  );
  let visible = messages;
  for (const question of pendingMessages) {
    visible = insertByTime(visible, question);
  }
  return unsent === null ? visible : [...visible, unsent];
};
