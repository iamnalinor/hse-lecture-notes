import type { ChatDocContext, ChatMessage, ChatQuote } from "#web/domain/chat/model.ts";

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

/** A question the server has not confirmed; a retry under the same id cannot be answered twice. */
export const unconfirmedQuestion = (args: SendArgs, requestId: string): UnsentQuestion => ({
  ...makeUserMsg(args.text, args.quote, args.docContext),
  status: "error",
  pendingRequestId: requestId,
  threadId: args.activeThreadId,
});

const unsentAfterStart = (args: SendArgs): "archive" | "keep" | "sent" => {
  if (
    args.clientRequestId !== undefined ||
    typeof args.retryMessage?.pendingRequestId === "string"
  ) {
    return "keep";
  }
  return args.keepDraft === true ? "sent" : "archive";
};

export const startOptimisticTurn = (
  setters: StreamStateSetters,
  args: SendArgs,
  requestId: string,
): void => {
  setters.startTurn({
    question: args.retryMessage === undefined ? unconfirmedQuestion(args, requestId) : undefined,
    unsent: unsentAfterStart(args),
  });
  setters.setBlock(null);
  setters.setIsStreaming(true);
  if (args.retryMessage !== undefined) {
    // The failed answer stays on screen until the server accepts the run (`onMeta` resets it):
    // a retry that fails again early must not flash the running state.
    return;
  }
  if (args.keepDraft !== true) {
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
  if (args.retryMessage === undefined && args.clientRequestId === undefined) {
    setters.restoreRejectedDraft(args, requestId);
  }
};

/** Keep rejected questions in the transcript for retry and avoid duplicating them in the composer. */
export const rejectOptimisticTurn = (
  setters: StreamStateSetters,
  args: SendArgs,
  requestId: string,
): void => {
  withdrawTurn(setters, args);
  if (args.retryMessage === undefined && args.clientRequestId === undefined) {
    setters.refuseTurn(requestId, {
      ...makeUserMsg(args.text, args.quote, args.docContext),
      status: "error",
      threadId: args.activeThreadId,
    });
  }
};
