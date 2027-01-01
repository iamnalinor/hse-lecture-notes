import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

import type { TurnstileHooks } from "#web/api/chat/widgets.ts";

import { TelegramLoginCancelled, TelegramLoginError } from "#web/api/chat/abort.ts";
import { BrowserVerificationError, describeAllowanceError } from "#web/api/chat/access.ts";
import { ensureChatAllowance, loginViaTelegram } from "#web/api/chat/client.ts";
import {
  announceLogin,
  readStoredAuth,
  readStoredDegraded,
  saveDegraded,
  storeQuestionLimit,
  subscribeAuthStorage,
} from "#web/api/chat/storage.ts";
import {
  type ChatBlock,
  type ChatDegraded,
  type ChatTier,
  type ChatUser,
  resolveQuestionLimit,
} from "#web/domain/chat/model.ts";
import { failureDetail } from "#web/domain/failure.ts";

/**
The question limit the page works with is a hint: the counter and the warning of the composer. The
server enforces the policy in force and names it when it refuses, so the number is never a reason
not to send.
*/
const useQuestionLimit = (initial: ReturnType<typeof readStoredAuth>) => {
  const [expiresAt, setExpiresAt] = useState(initial.allowanceExpiresAt);
  const [knownLimit, setKnownLimit] = useState(() =>
    resolveQuestionLimit(initial.maxQuestionChars),
  );
  const [expiredAt, setExpiredAt] = useState<null | number>(() =>
    initial.allowanceExpiresAt <= Date.now() ? initial.allowanceExpiresAt : null,
  );
  useEffect(() => {
    if (expiresAt === expiredAt) {
      return;
    }
    const timer = globalThis.setTimeout(
      () => {
        setExpiredAt(expiresAt);
      },
      Math.max(0, expiresAt - Date.now()),
    );
    return () => {
      globalThis.clearTimeout(timer);
    };
  }, [expiredAt, expiresAt]);
  const maxQuestionChars = expiresAt !== 0 && expiredAt === expiresAt ? Infinity : knownLimit;
  const setQuestionLimit = useCallback((limit: number | undefined, expiry: number) => {
    setExpiresAt(expiry);
    setKnownLimit(resolveQuestionLimit(limit));
  }, []);
  /** The limit the server named in a refusal is the one in force; the allowance stands, so its expiry stays. */
  const correctQuestionLimit = useCallback((limit: number): void => {
    setKnownLimit(limit);
    void storeQuestionLimit(limit);
  }, []);
  return { correctQuestionLimit, maxQuestionChars, setQuestionLimit };
};

export const useChatAuthState = () => {
  const initial = useMemo(() => readStoredAuth(), []);
  const { correctQuestionLimit, maxQuestionChars, setQuestionLimit } = useQuestionLimit(initial);
  const [tier, setTier] = useState<ChatTier>(initial.tier);
  const [user, setUser] = useState<ChatUser | null>(initial.user);
  const [degraded, setDegraded] = useState<ChatDegraded>(readStoredDegraded);
  const [block, setBlock] = useState<ChatBlock | null>(null);
  const [rateLimitUntil, setRateLimitUntil] = useState(0);
  const applyDegraded = useCallback((next: ChatDegraded): void => {
    saveDegraded(next);
    setDegraded(next);
  }, []);

  const applyBlock = useCallback((next: ChatBlock | null): void => {
    setBlock(next);
    setRateLimitUntil(
      next?.code === "rate_limited" ? Date.now() + (next.retryAfterSec ?? 15) * 1000 : 0,
    );
  }, []);

  useEffect(() => {
    const unblockAt = block?.code === "rate_limited" ? rateLimitUntil : block?.nextAvailableAt;
    if (typeof unblockAt !== "number") {
      return;
    }
    const timer = globalThis.setTimeout(
      () => {
        applyBlock(null);
      },
      Math.max(0, unblockAt - Date.now()),
    );
    return () => {
      globalThis.clearTimeout(timer);
    };
  }, [applyBlock, block, rateLimitUntil]);

  useEffect(
    () =>
      subscribeAuthStorage(() => {
        const fresh = readStoredAuth();
        if (
          fresh.user?.id !== user?.id ||
          (fresh.tier !== tier && block?.code === "tier_quota_exceeded")
        ) {
          applyBlock(null);
        }
        setDegraded(readStoredDegraded());
        setQuestionLimit(fresh.maxQuestionChars, fresh.allowanceExpiresAt);
        setTier(fresh.tier);
        setUser(fresh.user);
      }),
    [applyBlock, block?.code, setQuestionLimit, tier, user?.id],
  );

  return {
    block,
    correctQuestionLimit,
    degraded,
    rateLimitUntil,
    maxQuestionChars,
    setQuestionLimit,
    setBlock: applyBlock,
    setDegraded: applyDegraded,
    setTier,
    setUser,
    tier,
    user,
  };
};

type LoginDeps = {
  readonly setQuestionLimit: (limit: number | undefined, expiresAt: number) => void;
  readonly turnstileHooks: TurnstileHooks;
};

const abortOnSessionChange = (sessionToken: null | string, controller: AbortController) =>
  subscribeAuthStorage(() => {
    if (sessionToken !== readStoredAuth().sessionToken) {
      controller.abort();
    }
  });

const useLoginCheck = (deps: LoginDeps) => {
  type Check = { sessionToken: null | string } & (
    | { status: "checking" }
    | { status: "error"; message: string }
  );
  const [check, setCheck] = useState<Check | null>(null);
  const checkLogin = useCallback(async () => {
    const { sessionToken } = readStoredAuth();
    const active: Check = { sessionToken, status: "checking" };
    const controller = new AbortController();
    const unsubscribe = abortOnSessionChange(sessionToken, controller);
    setCheck(active);
    try {
      const access = await ensureChatAllowance(deps.turnstileHooks, { signal: controller.signal });
      if (sessionToken === readStoredAuth().sessionToken) {
        deps.setQuestionLimit(access.maxQuestionChars, access.allowanceExpiresAt);
      }
      setCheck((prev) => (prev === active ? null : prev));
    } catch (error) {
      const result: Check | null = controller.signal.aborted
        ? null
        : { sessionToken, status: "error", message: describeAllowanceError(error) };
      setCheck((prev) => (prev === active ? result : prev));
    } finally {
      unsubscribe();
    }
  }, [deps]);
  const current = check?.sessionToken === readStoredAuth().sessionToken ? check : null;
  return {
    checkingLogin: current?.status === "checking",
    verificationError: current?.status === "error" ? current.message : null,
    // Only a finished, failed check is cleared: a check still running keeps the login controls busy.
    clearVerificationError: () => {
      setCheck((prev) => (prev?.status === "error" ? null : prev));
    },
    checkLogin,
  };
};

const telegramErrors = {
  activation_expired: "Нажми еще раз, чтобы открыть Telegram.",
  popup_blocked:
    "Браузер заблокировал окно Telegram. Разреши всплывающие окна для этого сайта и попробуй еще раз.",
  blocked:
    "Политика безопасности страницы (CSP) заблокировала запрос входа через Telegram. Открой страницу во внешнем браузере.",
  timeout: "Telegram не ответил за 3 минуты. Обнови страницу или открой ее во внешнем браузере.",
  missing_token: "Telegram не вернул токен входа. Повтори попытку.",
};

const describeLoginError = (error: unknown): string => {
  if (!(error instanceof TelegramLoginError)) {
    return error instanceof BrowserVerificationError
      ? error.message
      : `Не удалось войти через Telegram: ${failureDetail(error)}`;
  }
  if (error.reason === "sdk_unavailable") {
    return error.sdkFailure === "timeout"
      ? "Скрипт Telegram не загрузился за 5 секунд. Попробуй еще раз."
      : "Не удалось загрузить скрипт Telegram. Попробуй еще раз.";
  }
  return telegramErrors[error.reason];
};

const useLoginAttempt = (isOpen: boolean, hooks: TurnstileHooks) => {
  type Attempt = ({ status: "busy" } | { status: "failed"; message: string }) & {
    token: null | string;
  };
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
      if (attempt.token === readStoredAuth().sessionToken) {
        return;
      }
      activeRef.current?.abort();
      activeRef.current = null;
      setAttempt(null);
    });
  }, [attempt]);
  const authenticate = useCallback(async () => {
    const { sessionToken } = readStoredAuth();
    const controller = new AbortController();
    activeRef.current = controller;
    setAttempt({ token: sessionToken, status: "busy" });
    try {
      const res = await loginViaTelegram(hooks, controller.signal);
      if (activeRef.current !== controller) {
        return null;
      }
      setAttempt(null);
      return res.user;
    } catch (error) {
      if (activeRef.current === controller) {
        setAttempt(
          error instanceof TelegramLoginCancelled
            ? null
            : { token: sessionToken, status: "failed", message: describeLoginError(error) },
        );
      }
      return null;
    } finally {
      if (activeRef.current === controller) {
        activeRef.current = null;
      }
    }
  }, [hooks]);
  const current = attempt?.token === readStoredAuth().sessionToken ? attempt : null;
  return {
    authenticate,
    isLoginBusy: current?.status === "busy",
    loginError: current?.status === "failed" ? current.message : null,
    clearLoginError: () => {
      setAttempt((prev) => (prev?.status === "failed" ? null : prev));
    },
  };
};

export const useTelegramAuthActions = (deps: LoginDeps & { readonly isOpen: boolean }) => {
  const { authenticate, isLoginBusy, loginError, clearLoginError } = useLoginAttempt(
    deps.isOpen,
    deps.turnstileHooks,
  );
  const { checkLogin, clearVerificationError, ...verification } = useLoginCheck(deps);
  const { checkingLogin } = verification;
  const login = useCallback(
    async (onLogin: (account: ChatUser) => void): Promise<void> => {
      if (isLoginBusy || checkingLogin) {
        return;
      }
      clearVerificationError();
      const account = await authenticate();
      if (account === null) {
        return;
      }
      onLogin(account);
      announceLogin();
      await checkLogin();
    },
    [authenticate, checkingLogin, checkLogin, clearVerificationError, isLoginBusy],
  );

  return {
    ...verification,
    clearLoginErrors: () => {
      clearVerificationError();
      clearLoginError();
    },
    isLoginBusy: isLoginBusy || checkingLogin,
    loginError,
    login,
  };
};
