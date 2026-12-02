import { useEffect, useRef } from "react";

import type { ChatMessage } from "#web/domain/chat/model.ts";

import type { useComposerDrafts } from "./use-composer-drafts.ts";

import { hasAnswerQuote } from "../messages/answer-quote.ts";

const hasChanged = (previous: ChatMessage | undefined, answer: ChatMessage): boolean =>
  previous?.id === answer.id &&
  (previous.contentTex !== answer.contentTex || previous.status !== answer.status);

export const useAnswerQuote = (
  composer: ReturnType<ReturnType<typeof useComposerDrafts>["forThread"]>,
  messages: readonly ChatMessage[],
): void => {
  const { quote } = composer;
  const previousAnswerRef = useRef<ChatMessage | undefined>(undefined);
  const answer =
    quote?.messageId === undefined
      ? undefined
      : messages.find((message) => message.id === quote.messageId);
  useEffect(() => {
    const previous = previousAnswerRef.current;
    if (answer?.status !== "running") {
      previousAnswerRef.current = answer;
    }
    if (
      quote !== null &&
      answer?.role === "assistant" &&
      answer.status !== "running" &&
      hasChanged(previous, answer) &&
      (answer.status === "error" || !hasAnswerQuote(answer.contentTex, quote.tex))
    ) {
      composer.invalidateAnswerQuote(quote);
    }
  }, [answer, composer, quote]);
};
