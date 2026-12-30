import { useCallback, useLayoutEffect, useRef, useState } from "react";

import type { TurnstileHooks } from "#web/api/chat/widgets.ts";
import type { ChatUser } from "#web/domain/chat/model.ts";

import { TelegramCodeSubmitError } from "#web/api/chat/abort.ts";
import { BrowserVerificationError } from "#web/api/chat/access.ts";
import { loginViaTelegramCode } from "#web/api/chat/client.ts";
import { readLoginKey, readStoredAuth, subscribeAuthStorage } from "#web/api/chat/storage.ts";
import { failureDetail } from "#web/domain/failure.ts";

import { useBackgroundBrowserCheck, useCodeAvailability } from "./use-code-availability.ts";

export type CodeLoginStatus =
  | { readonly kind: "checking" }
  | { readonly kind: "idle" }
  | { readonly kind: "invalid" }
  | { readonly kind: "network"; readonly detail: string }
  | { readonly kind: "ok" }
  | { readonly kind: "rate_limited"; readonly minutes: number };

export type CodeLoginDialogState = {
  readonly botUsername: string;
  readonly status: CodeLoginStatus;
};

type UseCodeLoginDeps = {
  readonly isOpen: boolean;
  readonly onAuthenticated: (
    account: ChatUser,
    onLogin: (account: ChatUser) => void,
  ) => Promise<void>;
  readonly turnstileHooks: TurnstileHooks;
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
  return {
    kind: "network",
    detail: error instanceof BrowserVerificationError ? error.message : failureDetail(error),
  };
};

const restoreFocus = (opener: HTMLElement | null): void => {
  if (opener?.isConnected !== true) {
    return;
  }
  globalThis.requestAnimationFrame(() => {
    if (opener.isConnected) {
      opener.focus({ preventScroll: true });
    }
  });
};

type DialogHandle = {
  readonly browserCheck: ReturnType<typeof useBackgroundBrowserCheck>;
  readonly dialogAbortRef: { readonly current: AbortController | null };
  readonly expectedLogin: null | string;
  readonly hasDialog: boolean;
  readonly markSelfSucceeded: () => void;
  readonly onAuthenticated: UseCodeLoginDeps["onAuthenticated"];
  readonly onLoginRef: { readonly current: ((account: ChatUser) => void) | null };
  readonly resetPreference: () => void;
  readonly setStatus: (status: CodeLoginStatus) => void;
  readonly teardown: (shouldRestoreFocus: boolean) => void;
};

const useCodeSubmit = (handle: DialogHandle) => {
  const submittingRef = useRef(false);

  const handleSuccess = useCallback(
    async (account: ChatUser): Promise<void> => {
      handle.markSelfSucceeded();
      handle.resetPreference();
      handle.setStatus({ kind: "ok" });
      if (handle.onLoginRef.current !== null) {
        await handle.onAuthenticated(account, handle.onLoginRef.current);
      }
      handle.teardown(false);
    },
    [handle],
  );

  const handleFailure = useCallback(
    (error: unknown): void => {
      if (isSessionChangedError(error)) {
        handle.resetPreference();
        handle.teardown(false);
        return;
      }
      handle.setStatus(toFailureStatus(error));
    },
    [handle],
  );

  const submitCode = useCallback(
    async (code: string): Promise<void> => {
      const controller = handle.dialogAbortRef.current;
      if (controller === null || !handle.hasDialog || submittingRef.current) {
        return;
      }
      submittingRef.current = true;
      handle.setStatus({ kind: "checking" });
      try {
        await handle.browserCheck.ensure(controller.signal);
        const session = await loginViaTelegramCode(code, handle.expectedLogin, controller.signal);
        if (handle.dialogAbortRef.current === controller && !controller.signal.aborted) {
          await handleSuccess(session.user);
        }
      } catch (error) {
        if (handle.dialogAbortRef.current === controller && !controller.signal.aborted) {
          handleFailure(error);
        }
      } finally {
        submittingRef.current = false;
      }
    },
    [handle, handleFailure, handleSuccess],
  );

  return {
    resetSubmitting: useCallback(() => {
      submittingRef.current = false;
    }, []),
    submitCode,
  };
};

type InternalDialog = CodeLoginDialogState & { readonly expectedLogin: null | string };

const resetFailedStatus = (prev: InternalDialog | null): InternalDialog | null =>
  prev === null || prev.status.kind === "checking" || prev.status.kind === "ok"
    ? prev
    : { ...prev, status: { kind: "idle" } };

type DialogControllerDeps = {
  readonly browserCheck: ReturnType<typeof useBackgroundBrowserCheck>;
  readonly onAuthenticated: UseCodeLoginDeps["onAuthenticated"];
  readonly onLoginRef: { readonly current: ((account: ChatUser) => void) | null };
  readonly openerRef: { readonly current: HTMLElement | null };
  readonly resetPreference: () => void;
};

const useCodeDialogController = ({
  browserCheck,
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

  const teardown = useCallback(
    (shouldRestoreFocus: boolean) => {
      dialogAbortRef.current?.abort();
      dialogAbortRef.current = null;
      browserCheck.clear();
      setDialog(null);
      if (shouldRestoreFocus) {
        restoreFocus(openerRef.current);
      }
    },
    [browserCheck, openerRef],
  );

  useLayoutEffect(() => {
    if (dialog === null) {
      return;
    }
    return subscribeAuthStorage(() => {
      if (selfSucceededRef.current || dialog.expectedLogin === readLoginKey()) {
        return;
      }
      resetPreference();
      teardown(false);
    });
  }, [dialog, resetPreference, teardown]);

  const start = useCallback(
    (botUsername: string, expectedLogin: null | string): void => {
      selfSucceededRef.current = false;
      const controller = new AbortController();
      dialogAbortRef.current = controller;
      if (readStoredAuth().browserToken === null) {
        browserCheck.start(controller.signal);
      }
      setDialog({ botUsername, expectedLogin, status: { kind: "idle" } });
    },
    [browserCheck],
  );

  const { resetSubmitting, submitCode } = useCodeSubmit({
    browserCheck,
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
    resetSubmitting();
    teardown(true);
  }, [resetPreference, resetSubmitting, teardown]);

  return { clearStatus, close, dialog, start, submitCode };
};

export const useCodeLogin = ({ isOpen, onAuthenticated, turnstileHooks }: UseCodeLoginDeps) => {
  const preferCodeRef = useRef(false);
  const openerRef = useRef<HTMLElement | null>(null);
  const onLoginRef = useRef<((account: ChatUser) => void) | null>(null);
  const resetPreference = useCallback(() => {
    preferCodeRef.current = false;
  }, []);
  const browserCheck = useBackgroundBrowserCheck(turnstileHooks);
  const controller = useCodeDialogController({
    browserCheck,
    onAuthenticated,
    onLoginRef,
    openerRef,
    resetPreference,
  });
  const availability = useCodeAvailability(isOpen, controller.start);

  const open = useCallback(
    async (onLogin: (account: ChatUser) => void, opener?: HTMLElement | null): Promise<void> => {
      onLoginRef.current = onLogin;
      if (opener !== undefined) {
        openerRef.current = opener;
      }
      await availability.load();
    },
    [availability],
  );

  const retryOpen = useCallback(async (): Promise<void> => {
    if (onLoginRef.current !== null) {
      await open(onLoginRef.current);
    }
  }, [open]);

  return {
    clearAvailabilityError: availability.clearError,
    clearStatus: controller.clearStatus,
    close: controller.close,
    codeLogin:
      controller.dialog === null
        ? null
        : { botUsername: controller.dialog.botUsername, status: controller.dialog.status },
    codeLoginError: availability.error,
    isLoadingAvailability: availability.isLoading,
    markPreferCodeNext: () => {
      preferCodeRef.current = true;
    },
    open,
    resetPreference,
    retryOpen,
    shouldPreferCode: () => preferCodeRef.current,
    submitCode: controller.submitCode,
  };
};
