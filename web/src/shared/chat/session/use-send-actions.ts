import type { ChatBlock, ChatDocContext, ChatQuote } from "#web/domain/chat/model.ts";

import type { UnsentQuestion } from "../stream/types.ts";
import type { ChatStreamController } from "../stream/use-stream.ts";
import type { useTelegramAuthActions } from "./use-state.ts";
import type { useThreadState } from "./use-thread-state.ts";

import { repeatArgs } from "../stream/helpers.ts";

type SendHookDeps = {
  readonly questions: readonly UnsentQuestion[];
  readonly block: ChatBlock | null;
  readonly tgAuth: ReturnType<typeof useTelegramAuthActions>;
  readonly docContext: ChatDocContext;
  readonly draft: string;
  readonly editQuestion: (id: string) => void;
  readonly quote: ChatQuote | null;
  readonly stream: ChatStreamController;
  readonly thr: ReturnType<typeof useThreadState>;
};

/** Nothing is sent while an answer streams or the thread is not on screen (still loading or failed). */
const isBusy = (thr: SendHookDeps["thr"]): boolean =>
  thr.isStreaming || thr.isThreadLoading || thr.isThreadFailed;

const retryAnswer = async (
  assistantMsgId: string,
  thr: SendHookDeps["thr"],
  stream: ChatStreamController,
): Promise<void> => {
  const idx = thr.messages.findIndex((m) => m.id === assistantMsgId);
  const userMsg = idx > 0 ? thr.messages[idx - 1] : undefined;
  const assistant = thr.messages.at(-1);
  if (
    userMsg?.role !== "user" ||
    assistant?.id !== assistantMsgId ||
    assistant.role !== "assistant"
  ) {
    return;
  }
  await stream.sendQuestion({
    activeThreadId: thr.activeThreadId,
    docContext: userMsg.page,
    quote: userMsg.quote,
    retryMessage: assistant,
    text: userMsg.contentTex,
  });
};

export const chatSendActions = ({
  docContext,
  draft,
  quote,
  stream,
  thr,
  questions,
  editQuestion,
  block,
  tgAuth,
}: SendHookDeps) => {
  const send = async (overrideText?: string): Promise<void> => {
    if (isBusy(thr)) {
      return;
    }
    const text = (overrideText ?? draft).trim();
    // The length limit is the server's to enforce: the number cached with the allowance may be stale.
    if (text === "" && quote === null) {
      return;
    }
    await stream.sendQuestion({ activeThreadId: thr.activeThreadId, docContext, quote, text });
  };

  return {
    retryMessage: async (id: string) => {
      if (block !== null || isBusy(thr)) {
        return;
      }
      const question = questions.find((item) => item.id === id);
      if (question === undefined) {
        await retryAnswer(id, thr, stream);
        return;
      }
      if (question.threadId !== thr.activeThreadId) {
        return;
      }
      if (question.unsent.kind === "to-edit") {
        editQuestion(id);
        return;
      }
      tgAuth.clearVerificationError();
      await stream.sendQuestion(repeatArgs(question));
    },
    send: async (text?: string) => {
      if (block !== null) {
        return;
      }
      tgAuth.clearVerificationError();
      await send(text);
    },
  };
};
