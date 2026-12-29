import { useCallback, useEffect, useRef, useState } from "react";

import type { TurnstileHooks } from "#web/api/chat/widgets.ts";

import { type ChatAccess, getChatEnvConfig } from "#web/api/chat/client.ts";
import {
  expireSession,
  invalidateAllowance,
  KEY_AUTH,
  readStoredAuth,
  SESSION_EXPIRED_EVENT,
} from "#web/api/chat/storage.ts";
import {
  type ActiveChatStream,
  type ChatStreamCallbacks,
  openChatMessageStream,
} from "#web/api/chat/stream.ts";

import type { SendArgs, StreamStateSetters } from "./types.ts";

import { type AllowanceOutcome, fetchAllowanceOutcome } from "./allowance.ts";
import { buildStreamCallbacks } from "./events.ts";
import {
  isRepeat,
  rejectOptimisticTurn,
  requestIdOf,
  rollbackOptimisticTurn,
  startOptimisticTurn,
} from "./helpers.ts";

export type ChatStreamController = {
  readonly detachActive: () => void;
  readonly isCheckingBrowser: boolean;
  readonly sendQuestion: (args: SendArgs) => Promise<void>;
  readonly stopActive: () => void;
};

const connectStream = (
  args: SendArgs,
  allowance: ChatAccess,
  { callbacks, clientRequestId, rememberInterrupted }: ReturnType<typeof startStreamTurn>,
): ActiveChatStream | null => {
  try {
    // Capture the session actually sent, since a newer one may be active when the reply arrives.
    const { sessionToken } = readStoredAuth();
    let isAdmitted = false;
    return openChatMessageStream(
      getChatEnvConfig().apiUrl,
      {
        allowanceToken: allowance.allowanceToken,
        browserToken: allowance.browserToken,
        clientRequestId,
        course: args.docContext.course,
        docId: args.docContext.docId,
        quote: args.quote,
        retryAssistantMessageId:
          args.retryMessage === undefined || args.retryMessage.runId === null
            ? null
            : args.retryMessage.id,
        sessionToken,
        text: args.text,
        threadId: args.activeThreadId,
      },
      {
        ...callbacks,
        onMeta: (meta) => {
          isAdmitted = true;
          callbacks.onMeta(meta);
        },
        onError: (error, rejectedToken) => {
          const expiredToken = rejectedToken ?? sessionToken;
          if (error.code === "allowance_expired") {
            void invalidateAllowance(allowance.allowanceToken);
          } else if (expiredToken !== null && error.code === "session_expired") {
            void expireSession(expiredToken, isAdmitted ? undefined : rememberInterrupted);
          }
          callbacks.onError(error);
        },
      },
    );
  } catch {
    callbacks.onCloseUnexpected();
    return null;
  }
};

const useStreamConnection = () => {
  const streamRef = useRef<ActiveChatStream | null>(null);
  const cancelledBeforeSendRef = useRef(false);
  const mountedRef = useRef(true);
  const sendingRef = useRef(false);
  const allowanceAbortRef = useRef<AbortController | null>(null);
  const detachRef = useRef<(() => void) | null>(null);
  const generationRef = useRef(0);
  const [isCheckingBrowser, setIsCheckingBrowser] = useState(false);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      allowanceAbortRef.current?.abort();
      streamRef.current?.disconnect();
    };
  }, []);

  const detachActive = useCallback((): void => {
    streamRef.current?.disconnect();
    detachRef.current?.();
    detachRef.current = null;
    generationRef.current += 1;
    allowanceAbortRef.current?.abort();
    allowanceAbortRef.current = null;
    streamRef.current = null;
    sendingRef.current = false;
    setIsCheckingBrowser(false);
  }, []);

  const stopActive = useCallback((): void => {
    if (streamRef.current !== null) {
      streamRef.current.stop();
      return;
    }
    cancelledBeforeSendRef.current = true;
    allowanceAbortRef.current?.abort();
  }, []);

  const clearActive = useCallback((): void => {
    detachRef.current = null;
    sendingRef.current = false;
    streamRef.current = null;
  }, []);

  return {
    streamRef,
    cancelledBeforeSendRef,
    mountedRef,
    sendingRef,
    allowanceAbortRef,
    detachRef,
    generationRef,
    isCheckingBrowser,
    setIsCheckingBrowser,
    detachActive,
    stopActive,
    clearActive,
  };
};

const startStreamTurn = (
  args: SendArgs,
  setters: StreamStateSetters,
  connection: ReturnType<typeof useStreamConnection>,
) => {
  const {
    generationRef,
    mountedRef,
    cancelledBeforeSendRef,
    sendingRef,
    allowanceAbortRef,
    detachRef,
    clearActive,
    setIsCheckingBrowser,
  } = connection;
  const generation = ++generationRef.current;
  const userId = readStoredAuth().user?.id;
  const isSameTurn = (): boolean =>
    mountedRef.current &&
    generationRef.current === generation &&
    userId === readStoredAuth().user?.id;
  const isCurrent = (): boolean => isSameTurn() && !cancelledBeforeSendRef.current;
  const clientRequestId =
    args.retryMessage?.pendingRequestId ?? requestIdOf(args.repeated) ?? crypto.randomUUID();
  sendingRef.current = true;
  cancelledBeforeSendRef.current = false;
  allowanceAbortRef.current = new AbortController();
  startOptimisticTurn(setters, args, clientRequestId);
  detachRef.current = () => {
    rollbackOptimisticTurn(setters, args, clientRequestId);
  };
  return {
    callbacks: buildStreamCallbacks(
      { args, clearActive, clientRequestId, setters },
      isSameTurn,
      () => mountedRef.current && userId === readStoredAuth().user?.id,
    ),

    clientRequestId,
    isRepeat: isRepeat(args),
    rememberInterrupted: () => {
      if (isSameTurn()) {
        setters.rememberInterrupted(clientRequestId, isRepeat(args));
      }
    },
    isCurrent,
    isSameTurn,
    context: {
      isCurrent,
      signal: allowanceAbortRef.current.signal,
      onChecking: () => {
        if (isSameTurn()) {
          setIsCheckingBrowser(true);
        }
      },
      onChecked: () => {
        if (isSameTurn()) {
          setIsCheckingBrowser(false);
        }
      },
    },
  };
};

const finishAccessFailure = (
  outcome: AllowanceOutcome,
  deps: {
    readonly args: SendArgs;
    readonly clientRequestId: string;
    readonly setters: StreamStateSetters;
    readonly connection: ReturnType<typeof useStreamConnection>;
    readonly callbacks: ChatStreamCallbacks;
  },
): void => {
  if (outcome.kind === "error") {
    deps.callbacks.onError({ code: "allowance_error", message: outcome.message });
  } else {
    deps.connection.clearActive();
    rejectOptimisticTurn(deps.setters, deps.args, {
      requestId: deps.clientRequestId,
      isStopped: deps.connection.cancelledBeforeSendRef.current,
    });
  }
};

const checkSendAllowance = async (
  turnstileHooks: TurnstileHooks,
  setters: StreamStateSetters,
  { clientRequestId, context, isRepeat }: ReturnType<typeof startStreamTurn>,
) => {
  const startingAuth = readStoredAuth();
  let isRetained = false;
  const onExpired = () => {
    if (isRetained) {
      return;
    }

    isRetained = true;
    setters.rememberInterrupted(clientRequestId, isRepeat);
  };
  const checkExpiration = () => {
    if (startingAuth.sessionToken === null) {
      return;
    }
    const current = readStoredAuth();
    if (
      current.sessionToken === null &&
      current.user === null &&
      current.browserToken === startingAuth.browserToken
    ) {
      onExpired();
    }
  };
  const onStorage = (event: StorageEvent) => {
    if (event.key === KEY_AUTH) {
      checkExpiration();
    }
  };
  globalThis.addEventListener(SESSION_EXPIRED_EVENT, onExpired, { signal: context.signal });
  globalThis.addEventListener("storage", onStorage, { capture: true, signal: context.signal });
  try {
    return await fetchAllowanceOutcome(turnstileHooks, setters, context);
  } finally {
    // The new value may be visible before the browser delivers the cross-tab storage event.
    checkExpiration();
    globalThis.removeEventListener(SESSION_EXPIRED_EVENT, onExpired);
    globalThis.removeEventListener("storage", onStorage, true);
  }
};

export const useChatStream = (
  setters: StreamStateSetters,
  turnstileHooks: TurnstileHooks,
  userId: number | undefined,
): ChatStreamController => {
  const connection = useStreamConnection();
  const { sendingRef, streamRef, detachRef, detachActive, isCheckingBrowser, stopActive } =
    connection;
  const sendQuestion = useCallback(
    async (args: SendArgs): Promise<void> => {
      if (sendingRef.current || readStoredAuth().user?.id !== userId) {
        return;
      }
      const turn = startStreamTurn(args, setters, connection);
      const { callbacks, clientRequestId, isCurrent, isSameTurn } = turn;
      const outcome = await checkSendAllowance(turnstileHooks, setters, turn);
      if (!isSameTurn()) {
        return;
      }
      if (outcome.kind !== "ok" || !isCurrent()) {
        finishAccessFailure(outcome, { args, clientRequestId, setters, connection, callbacks });
        return;
      }
      // The length limit is the server's to enforce: it checks the policy in force and names it.
      streamRef.current = connectStream(args, outcome.allowance, turn);
      if (streamRef.current !== null) {
        detachRef.current = callbacks.onCloseUnexpected;
      }
    },
    [connection, detachRef, sendingRef, setters, streamRef, turnstileHooks, userId],
  );

  return { detachActive, isCheckingBrowser, sendQuestion, stopActive };
};
