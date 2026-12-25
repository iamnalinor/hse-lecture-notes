import type {
  ChatDocContext,
  ChatMessage,
  ChatQuote,
  UnsentState,
} from "#web/domain/chat/model.ts";

import type { SendArgs, StreamStateSetters, UnsentQuestion } from "./types.ts";

export const makeUserMsg = (
  text: string,
  quote: ChatQuote | null,
  page: ChatDocContext,
): ChatMessage => ({
  contentTex: text,
  createdAt: Date.now(),
  page,
  errorMessage: null,
  id: `opt_u_${crypto.randomUUID()}`,
  quote,
  role: "user",
  runId: null,
  seq: 0,
  status: "done",
  steps: [],
});

export const makeAssistantMsg = (page: ChatDocContext): ChatMessage => ({
  contentTex: "",
  createdAt: Date.now(),
  page,
  errorMessage: null,
  id: `opt_a_${crypto.randomUUID()}`,
  quote: null,
  role: "assistant",
  runId: null,
  seq: 0,
  status: "running",
  steps: [],
});

export const patchLastAssistant = (
  prev: readonly ChatMessage[],
  updater: (msg: ChatMessage) => ChatMessage,
): readonly ChatMessage[] => {
  const idx = prev.findLastIndex((m) => m.role === "assistant");
  const current = idx === -1 ? undefined : prev[idx];
  return current === undefined
    ? prev
    : [...prev.slice(0, idx), updater(current), ...prev.slice(idx + 1)];
};

export const applyMetaMessageIds = (
  prev: readonly ChatMessage[],
  ids: { readonly assistantId: string; readonly runId: string; readonly userId: string },
): readonly ChatMessage[] => {
  const aIdx = prev.findLastIndex((m) => m.role === "assistant");
  if (aIdx === -1) {
    return prev;
  }
  // Older history responses omit request IDs. Replay metadata still identifies the saved pair.
  const history = prev.slice(0, aIdx - 1);
  if (
    history.some(
      (message, index) => message.id === ids.assistantId && history[index - 1]?.id === ids.userId,
    )
  ) {
    return history;
  }
  return prev.map((msg, idx) => {
    if (idx === aIdx) {
      return {
        ...msg,
        pendingRequestId: null,
        id: ids.assistantId,
        renderKey: msg.renderKey ?? msg.id,
        runId: ids.runId,
      };
    }
    if (idx === aIdx - 1 && msg.role === "user") {
      return { ...msg, id: ids.userId, renderKey: msg.renderKey ?? msg.id, runId: ids.runId };
    }
    return msg;
  });
};

export const resetRetryAssistant = (
  prev: readonly ChatMessage[],
  retryId: string,
): readonly ChatMessage[] => {
  const idx = prev.findIndex((m) => m.id === retryId);
  const target = idx === -1 ? undefined : prev[idx];
  if (target?.role !== "assistant" || idx !== prev.length - 1) {
    return prev;
  }
  const reset: ChatMessage = {
    ...target,
    contentTex: "",
    errorMessage: null,
    status: "running",
    suggestion: null,
    steps: [],
  };
  return [...prev.slice(0, -1), reset];
};

/** Local placeholders use sequence zero; the server numbers persisted messages starting at one. */
export const isUnconfirmedPlaceholder = (message: ChatMessage | undefined): boolean =>
  message?.seq === 0 &&
  message.role === "assistant" &&
  message.runId === null &&
  typeof message.pendingRequestId === "string";

type QuestionInput = Pick<SendArgs, "activeThreadId" | "docContext" | "quote" | "text">;

export const makeQuestion = (args: QuestionInput, unsent: UnsentState): UnsentQuestion => ({
  ...makeUserMsg(args.text, args.quote, args.docContext),
  threadId: args.activeThreadId,
  unsent,
});

export const requestIdOf = (question: ChatMessage | undefined): string | undefined =>
  question?.unsent?.kind === "unconfirmed" ? question.unsent.requestId : undefined;

export const repeatArgs = (question: UnsentQuestion): SendArgs => ({
  activeThreadId: question.threadId,
  docContext: question.page,
  quote: question.quote,
  repeated: question,
  text: question.contentTex,
});

/** The server may have the question from an earlier attempt. */
export const isRepeat = ({ repeated, retryMessage }: SendArgs): boolean =>
  retryMessage !== undefined || requestIdOf(repeated) !== undefined;

export const startOptimisticTurn = (
  setters: StreamStateSetters,
  args: SendArgs,
  requestId: string,
): void => {
  setters.startTurn({
    question:
      args.retryMessage === undefined
        ? makeQuestion(args, { kind: "unconfirmed", requestId })
        : undefined,
    repeated: args.repeated,
  });
  setters.setBlock(null);
  setters.setIsStreaming(true);
  if (args.retryMessage !== undefined) {
    // The failed answer stays on screen until the server accepts the run (`onMeta` resets it):
    // a retry that fails again early must not flash the running state.
    return;
  }
  if (args.repeated === undefined) {
    setters.setDraft("");
    setters.clearQuote();
  }
  const user = makeUserMsg(args.text, args.quote, args.docContext);
  const assistant = {
    ...makeAssistantMsg(args.docContext),
    pendingRequestId: requestId,
  };
  setters.setMessages((prev) => {
    const last = prev.at(-1);
    // A disconnected question lives in its draft archive once another turn starts.
    const messages = isUnconfirmedPlaceholder(last) ? prev.slice(0, -2) : prev;
    return [...messages, user, assistant];
  });
};

/** Takes the turn off the screen. */
export const withdrawTurn = (setters: StreamStateSetters, args: SendArgs): void => {
  setters.setIsStreaming(false);
  const original = args.retryMessage;
  if (original !== undefined) {
    setters.setMessages((prev) => prev.map((m) => (m.id === original.id ? original : m)));
    return;
  }
  setters.setMessages((prev) => prev.slice(0, -2));
};

export const rollbackOptimisticTurn = (
  setters: StreamStateSetters,
  args: SendArgs,
  requestId: string,
): void => {
  withdrawTurn(setters, args);
  // A repeated request may have reached the server the first time: it stays filed under its id.
  if (!isRepeat(args)) {
    setters.returnToComposer(requestId);
  }
};

/** Keep rejected questions in the transcript for retry and avoid duplicating them in the composer. */
export const rejectOptimisticTurn = (
  setters: StreamStateSetters,
  args: SendArgs,
  { requestId, isStopped = false }: { readonly requestId: string; readonly isStopped?: boolean },
): void => {
  withdrawTurn(setters, args);
  if (!isRepeat(args)) {
    // The reader who stopped a question does not expect a login to send it.
    setters.postponeQuestion(requestId, !isStopped);
  }
};
