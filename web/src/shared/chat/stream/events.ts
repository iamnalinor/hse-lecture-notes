import type { ChatStreamCallbacks } from "#web/api/chat/stream.ts";
import type { ChatStep } from "#web/domain/chat/model.ts";

import type { SendArgs, StreamStateSetters } from "./types.ts";

import {
  applyMetaMessageIds,
  isUnconfirmedPlaceholder,
  makeUserMsg,
  patchLastAssistant,
  rejectOptimisticTurn,
  resetRetryAssistant,
  unconfirmedQuestion,
  withdrawTurn,
} from "./helpers.ts";

const guardStreamCallbacks = (
  callbacks: ChatStreamCallbacks,
  isCurrent: () => boolean,
): ChatStreamCallbacks => {
  const guard =
    <Args extends readonly unknown[]>(listener: (...args: Args) => void) =>
    (...args: Args): void => {
      if (isCurrent()) {
        listener(...args);
      }
    };
  return {
    onCloseUnexpected: guard(callbacks.onCloseUnexpected),
    onDelta: guard(callbacks.onDelta),
    onStopError: guard(callbacks.onStopError),
    onDone: guard(callbacks.onDone),
    onError: guard(callbacks.onError),
    onMeta: guard(callbacks.onMeta),
    onStep: guard(callbacks.onStep),
    onTitle: guard(callbacks.onTitle),
  };
};

type CallbackDeps = {
  readonly clientRequestId: string;
  readonly args: SendArgs;
  readonly clearActive: () => void;
  readonly setters: StreamStateSetters;
};

const restoreInvalidQuote = (
  { setters, args, clientRequestId }: CallbackDeps,
  message: string,
): void => {
  setters.updateUnconfirmed(clientRequestId);
  setters.rejectQuote({
    ...makeUserMsg(args.text, null, args.docContext),
    threadId: args.activeThreadId,
    status: "error",
    errorMessage: message,
  });
};

const rejectInvalidQuote = (deps: CallbackDeps, message: string): void => {
  const { args, setters } = deps;
  if (isUnconfirmedPlaceholder(args.retryMessage)) {
    setters.setIsStreaming(false);
    setters.setMessages((prev) => prev.slice(0, -2));
  } else {
    withdrawTurn(setters, args);
  }
  restoreInvalidQuote(deps, message);
};

const failTurn = (
  deps: CallbackDeps,
  runId: null | string,
  error: Parameters<ChatStreamCallbacks["onError"]>[0],
): void => {
  const { setters, args, clientRequestId } = deps;
  if (
    runId === null &&
    ["context_too_large", "question_too_long", "payload_too_large"].includes(error.code)
  ) {
    // Over a newer draft it stays filed, now as refused: the reader edits it instead of repeating.
    if (typeof args.retryMessage?.runId !== "string") {
      setters.updateUnconfirmed(clientRequestId, {
        ...unconfirmedQuestion(args, clientRequestId),
        errorMessage: error.message,
      });
    }
    setters.restoreRejectedDraft(args, clientRequestId);
  }
  if (runId === null && error.code === "invalid_quote") {
    rejectInvalidQuote(deps, error.message);
    return;
  }
  if (runId === null && args.retryMessage !== undefined) {
    withdrawTurn(setters, args);
    setters.setMessages((prev) =>
      patchLastAssistant(prev, (msg) => ({ ...msg, errorMessage: error.message })),
    );
    return;
  }
  setters.setIsStreaming(false);
  setters.setMessages((prev) =>
    patchLastAssistant(prev, (m) => ({ ...m, status: "error", errorMessage: error.message })),
  );
};

const markUnconfirmed = ({ setters, args, clientRequestId }: CallbackDeps): void => {
  if (typeof args.retryMessage?.runId !== "string") {
    setters.updateUnconfirmed(clientRequestId, unconfirmedQuestion(args, clientRequestId));
  }
  setters.setIsStreaming(false);
  setters.setMessages((prev) =>
    patchLastAssistant(prev, (m) => ({
      ...(args.retryMessage ?? m),
      status: "error",
      pendingRequestId: clientRequestId,
      errorMessage: "Соединение прервано до подтверждения. Можно повторить запрос.",
    })),
  );
};

const finishTurn = (
  setters: StreamStateSetters,
  payload: Parameters<ChatStreamCallbacks["onDone"]>[0],
): void => {
  setters.setIsStreaming(payload.replayed === true);
  if (payload.replayed === true) {
    setters.setPollRunId(payload.runId);
    return;
  }
  setters.setDegraded(payload.degraded);
  if (payload.block !== null) {
    setters.setBlock(payload.block);
  }
  setters.setMessages((prev) =>
    patchLastAssistant(prev, (m) => ({
      ...m,
      contentTex: payload.text === "" ? m.contentTex : payload.text,
      status: payload.status,
      errorMessage: payload.errorMessage ?? null,
      suggestion: payload.status === "done" ? (payload.suggestion ?? null) : null,
      steps: payload.steps.length > 0 ? payload.steps : m.steps,
    })),
  );
};

const createStreamCallbacks = (deps: CallbackDeps): ChatStreamCallbacks => {
  const { args, clearActive, setters } = deps;
  let runId: null | string = null;

  const onStopError = (errorMessage: null | string): void => {
    setters.setMessages((prev) => patchLastAssistant(prev, (m) => ({ ...m, errorMessage })));
  };
  return {
    onStopError,
    onTitle: (threadId, title) => {
      setters.setThreads((prev) =>
        prev.map((t) => (t.id === threadId ? { ...t, title, generatedTitle: title } : t)),
      );
    },
    onCloseUnexpected: () => {
      clearActive();
      if (runId === null) {
        markUnconfirmed(deps);
      } else {
        onStopError(null);
        setters.setPollRunId(runId);
      }
    },
    onDelta: (delta) => {
      setters.setMessages((prev) =>
        patchLastAssistant(prev, (m) => ({ ...m, contentTex: m.contentTex + delta })),
      );
    },
    onDone: (payload) => {
      clearActive();
      finishTurn(setters, payload);
    },
    onError: (payload) => {
      clearActive();
      // The server checks the policy in force, which may have changed since the allowance cached its limit.
      if (payload.code === "question_too_long" && payload.maxQuestionChars !== undefined) {
        setters.correctQuestionLimit(payload.maxQuestionChars);
      }
      if (payload.block !== undefined && payload.block !== null) {
        setters.setBlock(payload.block);
        if (runId === null) {
          rejectOptimisticTurn(setters, args, deps.clientRequestId);
          return;
        }
      }
      failTurn(deps, runId, payload);
    },
    onMeta: (payload) => {
      const isFirstMeta = runId === null;
      runId = payload.runId;
      setters.updateUnconfirmed(deps.clientRequestId);
      setters.setActiveThreadId(payload.threadId);
      if (payload.replayed !== true) {
        setters.setDegraded(payload.degraded);
      }
      const retryId = args.retryMessage?.id;
      if (retryId !== undefined && isFirstMeta) {
        setters.setMessages((prev) => resetRetryAssistant(prev, retryId));
      }
      setters.setMessages((prev) =>
        applyMetaMessageIds(args.activeThreadId === null ? prev.slice(-2) : prev, {
          assistantId: payload.assistantMessageId,
          runId: payload.runId,
          userId: payload.userMessageId,
        }),
      );
      setters.setThreads((prev) => [
        {
          id: payload.threadId,
          contextLimited: payload.contextLimited === true,
          title: payload.threadTitle,
          generatedTitle: payload.generatedTitle ?? null,
          updatedAt: Date.now(),
        },
        ...prev.filter((t) => t.id !== payload.threadId),
      ]);
    },
    onStep: (steps: readonly ChatStep[]) => {
      setters.setMessages((prev) => patchLastAssistant(prev, (m) => ({ ...m, steps })));
    },
  };
};

export const buildStreamCallbacks = (
  deps: CallbackDeps,
  isCurrent: () => boolean,
  isOwner: () => boolean,
): ChatStreamCallbacks => ({
  ...guardStreamCallbacks(createStreamCallbacks(deps), isCurrent),
  onDetachedRejection: (error) => {
    if (
      !isOwner() ||
      error.code !== "invalid_quote" ||
      typeof deps.args.retryMessage?.runId === "string"
    ) {
      return;
    }
    restoreInvalidQuote(deps, error.message);
  },
});
