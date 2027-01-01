import {
  type Dispatch,
  type SetStateAction,
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

import type { ChatUser } from "#web/domain/chat/model.ts";

import { TelegramCodeSubmitError } from "#web/api/chat/abort.ts";
import { fetchTelegramCodeBot, loginViaTelegramCode } from "#web/api/chat/client.ts";
import { readLoginKey, subscribeAuthStorage } from "#web/api/chat/storage.ts";
import { failureDetail } from "#web/domain/failure.ts";

/** The accepted code stays on screen until its animation (`ai-otp-accept`) has played and the text is read. */
const ACCEPTED_MS = 1100;

export type CodeLoginStatus =
  | { readonly kind: "checking" }
  | { readonly kind: "idle" }
  | { readonly kind: "invalid" }
  | { readonly kind: "network"; readonly detail: string }
  | { readonly kind: "ok" }
  | { readonly kind: "rate_limited"; readonly minutes: number };

/** The dialog opens before the server has named the bot: the reader sees the way in at once. */
export type CodeLoginBot =
  | { readonly kind: "failed"; readonly detail: string }
  | { readonly kind: "loading" }
  | { readonly kind: "ready"; readonly username: string };

export type CodeLoginDialogState = {
  readonly bot: CodeLoginBot;
  /** Gets the focus back when the reader closes the dialog. */
  readonly opener?: HTMLElement | null;
  readonly status: CodeLoginStatus;
};

type UseCodeLoginDeps = {
  readonly isOpen: boolean;
  readonly onAuthenticated: (account: ChatUser, onLogin: (account: ChatUser) => void) => void;
};

const isSessionChangedError = (error: unknown): boolean =>
  error instanceof Error && error.message === "Chat session changed";

const toFailureStatus = (error: unknown): CodeLoginStatus => {
  if (error instanceof TelegramCodeSubmitError) {
    if (error.kind === "invalid") {
      return { kind: "invalid" };
    }
    if (error.kind === "rate_limited") {
      return {
        kind: "rate_limited",
        minutes: Math.max(1, Math.ceil((error.retryAfterSec ?? 60) / 60)),
      };
    }
    return { kind: "network", detail: error.message };
  }
  return { kind: "network", detail: failureDetail(error) };
};

type DialogHandle = {
  readonly dialogAbortRef: { readonly current: AbortController | null };
  readonly expectedLogin: null | string;
  readonly hasDialog: boolean;
  readonly markSelfSucceeded: () => void;
  readonly onAuthenticated: UseCodeLoginDeps["onAuthenticated"];
  readonly onLoginRef: { readonly current: ((account: ChatUser) => void) | null };
  readonly resetPreference: () => void;
  readonly setStatus: (status: CodeLoginStatus) => void;
  readonly teardown: () => void;
};

const useCodeSubmit = (handle: DialogHandle) => {
  // Belongs to one opening of the dialog: a request left over from a closed one does not hold the next.
  const submittingRef = useRef<AbortController | null>(null);

  const handleSuccess = useCallback(
    async (account: ChatUser, controller: AbortController): Promise<void> => {
      handle.markSelfSucceeded();
      handle.resetPreference();
      handle.setStatus({ kind: "ok" });
      if (handle.onLoginRef.current !== null) {
        handle.onAuthenticated(account, handle.onLoginRef.current);
      }
      await new Promise((resolve) => {
        globalThis.setTimeout(resolve, ACCEPTED_MS);
      });
      if (handle.dialogAbortRef.current === controller) {
        handle.teardown();
      }
    },
    [handle],
  );

  const handleFailure = useCallback(
    (error: unknown): void => {
      if (isSessionChangedError(error)) {
        handle.resetPreference();
        handle.teardown();
        return;
      }
      handle.setStatus(toFailureStatus(error));
    },
    [handle],
  );

  const submitCode = useCallback(
    async (code: string): Promise<void> => {
      const controller = handle.dialogAbortRef.current;
      if (controller === null || !handle.hasDialog || submittingRef.current === controller) {
        return;
      }
      submittingRef.current = controller;
      handle.setStatus({ kind: "checking" });
      try {
        const session = await loginViaTelegramCode(code, handle.expectedLogin, controller.signal);
        if (handle.dialogAbortRef.current === controller && !controller.signal.aborted) {
          await handleSuccess(session.user, controller);
        }
      } catch (error) {
        if (handle.dialogAbortRef.current === controller && !controller.signal.aborted) {
          handleFailure(error);
        }
      } finally {
        if (submittingRef.current === controller) {
          submittingRef.current = null;
        }
      }
    },
    [handle, handleFailure, handleSuccess],
  );

  return submitCode;
};

type InternalDialog = CodeLoginDialogState & { readonly expectedLogin: null | string };

const resetFailedStatus = (prev: InternalDialog | null): InternalDialog | null =>
  prev === null || prev.status.kind === "checking" || prev.status.kind === "ok"
    ? prev
    : { ...prev, status: { kind: "idle" } };

const useBotName = (
  dialogAbortRef: DialogHandle["dialogAbortRef"],
  setDialog: Dispatch<SetStateAction<InternalDialog | null>>,
) =>
  useCallback(async (): Promise<void> => {
    const controller = dialogAbortRef.current;
    if (controller === null) {
      return;
    }
    const setBot = (bot: CodeLoginBot): void => {
      if (dialogAbortRef.current === controller) {
        // An accepted code needs no bot any more: a late failure would contradict it.
        setDialog((prev) => (prev === null || prev.status.kind === "ok" ? prev : { ...prev, bot }));
      }
    };
    setBot({ kind: "loading" });
    try {
      setBot({ kind: "ready", username: await fetchTelegramCodeBot(controller.signal) });
    } catch (error) {
      setBot({ kind: "failed", detail: failureDetail(error) });
    }
  }, [dialogAbortRef, setDialog]);

type DialogControllerDeps = {
  readonly isOpen: boolean;
  readonly onAuthenticated: UseCodeLoginDeps["onAuthenticated"];
  readonly onLoginRef: { readonly current: ((account: ChatUser) => void) | null };
  readonly openerRef: { readonly current: HTMLElement | null };
  readonly resetPreference: () => void;
};

const useCodeDialogController = ({
  isOpen,
  onAuthenticated,
  onLoginRef,
  openerRef,
  resetPreference,
}: DialogControllerDeps) => {
  const [dialog, setDialog] = useState<InternalDialog | null>(null);
  const dialogAbortRef = useRef<AbortController | null>(null);
  const selfSucceededRef = useRef(false);

  const setStatus = useCallback((status: CodeLoginStatus): void => {
    setDialog((prev) => (prev === null ? null : { ...prev, status }));
  }, []);

  const teardown = useCallback(() => {
    dialogAbortRef.current?.abort();
    dialogAbortRef.current = null;
    setDialog(null);
  }, []);

  useLayoutEffect(() => {
    if (dialog === null) {
      return;
    }
    return subscribeAuthStorage(() => {
      if (selfSucceededRef.current || dialog.expectedLogin === readLoginKey()) {
        return;
      }
      resetPreference();
      teardown();
    });
  }, [dialog, resetPreference, teardown]);

  // The dialog belongs to the chat: closing the chat closes it too.
  useLayoutEffect(() => (isOpen ? teardown : undefined), [isOpen, teardown]);

  const loadBot = useBotName(dialogAbortRef, setDialog);

  const start = useCallback(async (): Promise<void> => {
    selfSucceededRef.current = false;
    dialogAbortRef.current?.abort();
    dialogAbortRef.current = new AbortController();
    setDialog({
      bot: { kind: "loading" },
      expectedLogin: readLoginKey(),
      opener: openerRef.current,
      status: { kind: "idle" },
    });
    await loadBot();
  }, [loadBot, openerRef]);

  const submitCode = useCodeSubmit({
    dialogAbortRef,
    expectedLogin: dialog?.expectedLogin ?? null,
    hasDialog: dialog !== null,
    markSelfSucceeded: () => {
      selfSucceededRef.current = true;
    },
    onAuthenticated,
    onLoginRef,
    resetPreference,
    setStatus,
    teardown,
  });

  const clearStatus = useCallback(() => {
    setDialog(resetFailedStatus);
  }, []);

  const close = useCallback(() => {
    resetPreference();
    teardown();
  }, [resetPreference, teardown]);

  return { clearStatus, close, dialog, loadBot, start, submitCode };
};

export const useCodeLogin = ({ isOpen, onAuthenticated }: UseCodeLoginDeps) => {
  const preferCodeRef = useRef(false);
  const openerRef = useRef<HTMLElement | null>(null);
  const onLoginRef = useRef<((account: ChatUser) => void) | null>(null);
  const resetPreference = useCallback(() => {
    preferCodeRef.current = false;
  }, []);
  const controller = useCodeDialogController({
    isOpen,
    onAuthenticated,
    onLoginRef,
    openerRef,
    resetPreference,
  });
  const { start } = controller;

  const open = useCallback(
    async (onLogin: (account: ChatUser) => void, opener: HTMLElement | null): Promise<void> => {
      onLoginRef.current = onLogin;
      openerRef.current = opener;
      await start();
    },
    [start],
  );

  return {
    clearStatus: controller.clearStatus,
    close: controller.close,
    codeLogin: controller.dialog,
    markPreferCodeNext: () => {
      preferCodeRef.current = true;
    },
    open,
    resetPreference,
    retryBot: controller.loadBot,
    shouldPreferCode: () => preferCodeRef.current,
    submitCode: controller.submitCode,
  };
};
