import { useCallback, useEffect, useMemo, useState } from "react";

import type { TurnstileHooks } from "#web/api/chat/widgets.ts";

import { describeAllowanceError } from "#web/api/chat/access.ts";
import { ensureChatAllowance } from "#web/api/chat/client.ts";
import {
  announceLogin,
  readLoginKey,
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

import { useCodeLogin } from "./use-code-login.ts";
import { useLoginAttempt } from "./use-login-attempt.ts";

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

const abortOnSessionChange = (loginKey: null | string, controller: AbortController) =>
  subscribeAuthStorage(() => {
    if (loginKey !== readLoginKey()) {
      controller.abort();
    }
  });

const useLoginCheck = (deps: LoginDeps) => {
  type Check = { loginKey: null | string } & (
    | { status: "checking" }
    | { status: "error"; message: string }
  );
  const [check, setCheck] = useState<Check | null>(null);
  const checkLogin = useCallback(async () => {
    const loginKey = readLoginKey();
    const active: Check = { loginKey, status: "checking" };
    const controller = new AbortController();
    const unsubscribe = abortOnSessionChange(loginKey, controller);
    setCheck(active);
    try {
      const access = await ensureChatAllowance(deps.turnstileHooks, { signal: controller.signal });
      if (loginKey === readLoginKey()) {
        deps.setQuestionLimit(access.maxQuestionChars, access.allowanceExpiresAt);
      }
      setCheck((prev) => (prev === active ? null : prev));
    } catch (error) {
      const result: Check | null = controller.signal.aborted
        ? null
        : { loginKey, status: "error", message: describeAllowanceError(error) };
      setCheck((prev) => (prev === active ? result : prev));
    } finally {
      unsubscribe();
    }
  }, [deps]);
  const current = check?.loginKey === readLoginKey() ? check : null;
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

const acceptLogin = (account: ChatUser, onLogin: (account: ChatUser) => void): void => {
  onLogin(account);
  announceLogin();
};

type PopupOutcomeHandlerDeps = {
  readonly code: Pick<
    ReturnType<typeof useCodeLogin>,
    "markPreferCodeNext" | "open" | "resetPreference"
  >;
  readonly finishLogin: (account: ChatUser, onLogin: (account: ChatUser) => void) => Promise<void>;
  readonly onLogin: (account: ChatUser) => void;
  readonly opener: HTMLElement | null;
};

const handlePopupOutcome = async (
  outcome: Awaited<ReturnType<ReturnType<typeof useLoginAttempt>["authenticate"]>>,
  deps: PopupOutcomeHandlerDeps,
): Promise<void> => {
  switch (outcome.kind) {
    case "ok": {
      deps.code.resetPreference();
      await deps.finishLogin(outcome.user, deps.onLogin);
      break;
    }
    case "fallback_code": {
      await deps.code.open(deps.onLogin, deps.opener);
      break;
    }
    case "popup_incomplete": {
      deps.code.markPreferCodeNext();
      break;
    }
    case "cancelled":
    case "failed": {
      break;
    }
  }
};

export const useTelegramAuthActions = (deps: LoginDeps & { readonly isOpen: boolean }) => {
  const { authenticate, isLoginBusy, loginError, clearLoginError } = useLoginAttempt(
    deps.isOpen,
    deps.turnstileHooks,
  );
  const { checkLogin, clearVerificationError, ...verification } = useLoginCheck(deps);
  const { checkingLogin } = verification;
  const finishLogin = useCallback(
    async (account: ChatUser, onLogin: (account: ChatUser) => void): Promise<void> => {
      acceptLogin(account, onLogin);
      await checkLogin();
    },
    [checkLogin],
  );
  const code = useCodeLogin({
    isOpen: deps.isOpen,
    // No browser check here: it could cover the dialog. The next question asks for one itself.
    onAuthenticated: acceptLogin,
  });
  const clearLoginErrors = useCallback(() => {
    clearVerificationError();
    clearLoginError();
    code.clearAvailabilityError();
  }, [clearLoginError, clearVerificationError, code]);
  const isLoginLocked =
    isLoginBusy || checkingLogin || code.isLoadingAvailability || code.codeLogin !== null;
  const login = useCallback(
    async (onLogin: (account: ChatUser) => void): Promise<void> => {
      if (isLoginLocked) {
        return;
      }
      const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      clearLoginErrors();
      if (code.shouldPreferCode()) {
        await code.open(onLogin, opener);
        return;
      }
      await handlePopupOutcome(await authenticate(), { code, finishLogin, onLogin, opener });
    },
    [authenticate, clearLoginErrors, code, finishLogin, isLoginLocked],
  );

  return {
    ...verification,
    clearCodeLoginStatus: code.clearStatus,
    clearLoginErrors,
    closeCodeLogin: code.close,
    codeLogin: code.codeLogin,
    codeLoginError: code.codeLoginError,
    isLoginBusy: isLoginBusy || checkingLogin || code.isLoadingAvailability,
    loginError,
    login,
    retryCodeLogin: code.retryOpen,
    submitLoginCode: code.submitCode,
  };
};
