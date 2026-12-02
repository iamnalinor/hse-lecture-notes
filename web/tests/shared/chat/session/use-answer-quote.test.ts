import { act, renderHook } from "@testing-library/react";
import { beforeEach, expect, it } from "vitest";

import type { ChatMessage } from "#web/domain/chat/model.ts";

import { useAnswerQuote } from "#web/shared/chat/session/use-answer-quote.ts";
import {
  forgetCarriedDrafts,
  useComposerDrafts,
} from "#web/shared/chat/session/use-composer-drafts.ts";
import { makeAssistantMsg } from "#web/shared/chat/stream/helpers.ts";

beforeEach(forgetCarriedDrafts);

it.each(["Другой текст", "Фрагмент остался здесь"])(
  "checks a quote from a running answer against its final content %s",
  (contentTex) => {
    const running = { ...makeAssistantMsg({ course: "", docId: "" }), contentTex: "Фрагмент" };
    const quote = { label: "Ответ", messageId: running.id, tex: running.contentTex };
    const { result, rerender } = renderHook(
      ({ answer }: { answer: ChatMessage }) => {
        const composer = useComposerDrafts("", null).forThread("t");
        useAnswerQuote(composer, [answer]);
        return composer;
      },
      { initialProps: { answer: running } },
    );

    act(() => {
      result.current.setDraft("Уточнение");
      result.current.setQuote(quote);
    });
    expect(result.current.quote).toEqual(quote);
    rerender({ answer: { ...running, contentTex, status: "done" } });

    expect(result.current.text).toBe("Уточнение");
    expect(result.current.quote).toEqual(contentTex.includes(quote.tex) ? quote : null);
  },
);
