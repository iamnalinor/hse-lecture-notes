import { useCallback, useLayoutEffect, useRef, useState } from "react";

import type { TurnstileHooks } from "#web/api/chat/widgets.ts";
import type { ChatUser } from "#web/domain/chat/model.ts";

import { TelegramLoginCancelled, TelegramLoginError } from "#web/api/chat/abort.ts";
import { BrowserVerificationError } from "#web/api/chat/access.ts";
import { loginViaTelegram } from "#web/api/chat/client.ts";
import { readLoginKey, subscribeAuthStorage } from "#web/api/chat/storage.ts";
import { failureDetail } from "#web/domain/failure.ts";

const telegramErrors = {
  activation_expired: "Нажми еще раз, чтобы открыть Telegram.",
  popup_blocked:
    "Браузер заблокировал окно Telegram. Разреши всплывающие окна для этого сайта и попробуй еще раз.",
  timeout: "Telegram не ответил за 3 минуты. Нажми еще раз, чтобы войти по коду.",
  missing_token: "Telegram не вернул токен входа. Нажми еще раз, чтобы войти по коду.",
};

const describeLoginError = (error: unknown): string => {
  // The reasons without a text of their own open the code dialog instead of an error.
  if (
    error instanceof TelegramLoginError &&
    error.reason !== "sdk_unavailable" &&
    error.reason !== "blocked"
  ) {
    return telegramErrors[error.reason];
  }
  return error instanceof BrowserVerificationError
    ? error.message
    : `Не удалось войти через Telegram: ${failureDetail(error)}`;
};

export type PopupOutcome =
  | { readonly kind: "cancelled" }
  | { readonly kind: "failed" }
  | { readonly kind: "fallback_code" }
  | { readonly kind: "ok"; readonly user: ChatUser }
  | { readonly kind: "popup_incomplete" };

const classifyTelegramFailure = (error: unknown): PopupOutcome => {
  if (error instanceof TelegramLoginCancelled) {
    return error.source === "popup" ? { kind: "popup_incomplete" } : { kind: "cancelled" };
  }
  if (error instanceof TelegramLoginError) {
    if (error.reason === "sdk_unavailable" || error.reason === "blocked") {
      return { kind: "fallback_code" };
    }
    if (error.reason === "timeout" || error.reason === "missing_token") {
      return { kind: "popup_incomplete" };
    }
  }
  return { kind: "failed" };
};

type Attempt = {
  loginKey: null | string;
} & ({ status: "busy" } | { status: "failed"; message: string });

const toFailureAttempt = (
  error: unknown,
  loginKey: null | string,
): { readonly attempt: Attempt | null; readonly outcome: PopupOutcome } => {
  const outcome = classifyTelegramFailure(error);
  const shouldHide =
    outcome.kind === "fallback_code" ||
    outcome.kind === "cancelled" ||
    error instanceof TelegramLoginCancelled;
  return {
    attempt: shouldHide ? null : { loginKey, status: "failed", message: describeLoginError(error) },
    outcome,
  };
};

const runPopupAttempt = async (
  hooks: TurnstileHooks,
  signal: AbortSignal,
  loginKey: null | string,
): Promise<{ readonly attempt: Attempt | null; readonly outcome: PopupOutcome }> => {
  try {
    const res = await loginViaTelegram(hooks, signal);
    return { attempt: null, outcome: { kind: "ok", user: res.user } };
  } catch (error) {
    return toFailureAttempt(error, loginKey);
  }
};

export const useLoginAttempt = (isOpen: boolean, hooks: TurnstileHooks) => {
  const [attempt, setAttempt] = useState<Attempt | null>(null);
  const activeRef = useRef<AbortController | null>(null);

  useLayoutEffect(() => {
    if (!isOpen) {
      return;
    }
    return () => {
      // Only the SDK wait observes this signal. An open popup survives a panel remount.
      activeRef.current?.abort();
    };
  }, [isOpen]);

  useLayoutEffect(() => {
    if (attempt === null) {
      return;
    }
    return subscribeAuthStorage(() => {
      if (attempt.loginKey === readLoginKey()) {
        return;
      }
      activeRef.current?.abort();
      activeRef.current = null;
      setAttempt(null);
    });
  }, [attempt]);

  const authenticate = useCallback(async (): Promise<PopupOutcome> => {
    const loginKey = readLoginKey();
    const controller = new AbortController();
    activeRef.current = controller;
    setAttempt({ loginKey, status: "busy" });
    const result = await runPopupAttempt(hooks, controller.signal, loginKey);
    if (activeRef.current !== controller) {
      return { kind: "cancelled" };
    }
    activeRef.current = null;
    setAttempt(result.attempt);
    // The chat was closed meanwhile: a login finished in the popup still counts, a new dialog does not open.
    return controller.signal.aborted && result.outcome.kind === "fallback_code"
      ? { kind: "cancelled" }
      : result.outcome;
  }, [hooks]);

  const current = attempt?.loginKey === readLoginKey() ? attempt : null;
  return {
    authenticate,
    isLoginBusy: current?.status === "busy",
    loginError: current?.status === "failed" ? current.message : null,
    clearLoginError: () => {
      setAttempt((prev) => (prev?.status === "failed" ? null : prev));
    },
  };
};
