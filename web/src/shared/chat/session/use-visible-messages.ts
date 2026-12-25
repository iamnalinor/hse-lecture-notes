import { useEffect } from "react";

import type { ChatMessage } from "#web/domain/chat/model.ts";

import type { useComposerDrafts } from "./use-composer-drafts.ts";

import { requestIdOf } from "../stream/helpers.ts";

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
  const { questions, confirmFrom } = composer;
  useEffect(() => {
    confirmFrom(messages);
  }, [confirmFrom, messages]);
  let visible = messages;
  for (const question of questions) {
    const requestId = requestIdOf(question);
    const isShown =
      requestId !== undefined &&
      messages.some(
        (message) =>
          message.pendingRequestId === requestId || message.clientRequestId === requestId,
      );
    visible = isShown ? visible : insertByTime(visible, question);
  }
  return visible;
};
