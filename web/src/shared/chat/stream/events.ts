import type { ChatStreamCallbacks } from "#web/api/chat/stream.ts";
import type { ChatDegraded, ChatStep } from "#web/domain/chat/model.ts";

import type { SendArgs, StreamStateSetters } from "./types.ts";

import {
  applyMetaMessageIds,
  isUnconfirmedPlaceholder,
  makeQuestion,
  patchLastAssistant,
  rejectOptimisticTurn,
  resetRetryAssistant,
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

/**
The same request would be refused again: the reader has to change the question or take it elsewhere. A refusal
that a reload or waiting lifts (`invalid_frame`, a quota) is not here, nor is `client_request_conflict`: the
server may have the question already, and only a repeat under the same id cannot ask it twice.
*/
const FINAL_REFUSALS: ReadonlySet<string> = new Set([
  "context_too_large",
  "invalid_context",
  "invalid_quote",
  "payload_too_large",
  "question_too_long",
  "thread_not_found",
]);

type Refusal = { readonly code: string; readonly message: string };

/** A quote of a page the server no longer has is as stale as one no longer on its page. */
const isStaleQuote = (code: string, quote: SendArgs["quote"]): boolean =>
  code === "invalid_quote" || (code === "invalid_context" && quote?.messageId === undefined);

/** The question goes back to its own thread for an edit, with the reason; a stale quote does not. */
const returnRefused = (
  { setters, args, clientRequestId }: CallbackDeps,
  { code, message }: Refusal,
): void => {
  const quote = isStaleQuote(code, args.quote) ? null : args.quote;
  setters.rejectQuestion(clientRequestId, {
    quote,
    threadId: args.activeThreadId,
    reason: message,
  });
};

/** The thread is gone, and the reader is already elsewhere: its question can only go to a new chat. */
const forNewChat = (args: SendArgs): SendArgs => ({
  ...args,
  activeThreadId: null,
  quote: args.quote?.messageId === undefined ? args.quote : null,
});

const rejectTurn = (deps: CallbackDeps, refusal: Refusal): void => {
  const { args, clientRequestId, setters } = deps;
  if (isUnconfirmedPlaceholder(args.retryMessage)) {
    setters.setIsStreaming(false);
    setters.setMessages((prev) => prev.slice(0, -2));
  } else {
    withdrawTurn(setters, args);
    if (args.retryMessage !== undefined) {
      // The question of an answer from the history has not been filed here: only a filed one can return.
      setters.fileQuestion(makeQuestion(args, { kind: "unconfirmed", requestId: clientRequestId }));
    }
  }
  returnRefused(deps, refusal);
};

const failTurn = (
  deps: CallbackDeps,
  runId: null | string,
  error: Parameters<ChatStreamCallbacks["onError"]>[0],
): void => {
  const { setters, args } = deps;
  if (runId === null && FINAL_REFUSALS.has(error.code)) {
    rejectTurn(deps, error);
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
    setters.fileQuestion(makeQuestion(args, { kind: "unconfirmed", requestId: clientRequestId }));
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

/** The warning about spent quota is decided when a run is admitted, and both its frames carry that answer. */
const isSameDegraded = (a: ChatDegraded | undefined, b: ChatDegraded): boolean =>
  a?.active === b.active && (a.restoresAt ?? null) === (b.restoresAt ?? null);

const finishTurn = (
  setters: StreamStateSetters,
  payload: Parameters<ChatStreamCallbacks["onDone"]>[0],
  admitted: ChatDegraded | undefined,
): void => {
  setters.setIsStreaming(payload.replayed === true);
  if (payload.replayed === true) {
    setters.setPollRunId(payload.runId);
    return;
  }
  // A repeat of the admission's answer may be older than what another tab has learned meanwhile.
  if (!isSameDegraded(admitted, payload.degraded)) {
    setters.setDegraded(payload.degraded);
  }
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

const admittedThread = (payload: Parameters<ChatStreamCallbacks["onMeta"]>[0]) => ({
  id: payload.threadId,
  contextLimited: payload.contextLimited === true,
  title: payload.threadTitle,
  generatedTitle: payload.generatedTitle ?? null,
  updatedAt: Date.now(),
});

const createStreamCallbacks = (deps: CallbackDeps): ChatStreamCallbacks => {
  const { args, clearActive, setters } = deps;
  let runId: null | string = null;
  let admitted: ChatDegraded | undefined;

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
      finishTurn(setters, payload, admitted);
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
          rejectOptimisticTurn(setters, args, { requestId: deps.clientRequestId });
          return;
        }
      }
      failTurn(deps, runId, payload);
    },
    onMeta: (payload) => {
      const isFirstMeta = runId === null;
      runId = payload.runId;
      setters.dropQuestion(deps.clientRequestId);
      setters.setActiveThreadId(payload.threadId);
      if (payload.replayed !== true) {
        admitted = payload.degraded;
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
        admittedThread(payload),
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
      !FINAL_REFUSALS.has(error.code) ||
      typeof deps.args.retryMessage?.runId === "string"
    ) {
      return;
    }
    const args = error.code === "thread_not_found" ? forNewChat(deps.args) : deps.args;
    returnRefused({ ...deps, args }, error);
  },
});
