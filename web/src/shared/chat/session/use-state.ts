import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import type { TurnstileHooks } from "#web/api/chat/widgets.ts";

import { TelegramLoginCancelled } from "#web/api/chat/abort.ts";
import { BrowserVerificationError, describeAllowanceError } from "#web/api/chat/access.ts";
import { type ChatAccess, ensureChatAllowance, loginViaTelegram } from "#web/api/chat/client.ts";
import {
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
    applyLogin: (account: ChatUser, nextTier: ChatTier) => {
      setDegraded(readStoredDegraded());
      setTier(nextTier);
      setUser(account);
      applyBlock(null);
    },
    setDegraded: applyDegraded,
    setTier,
    setUser,
    tier,
    user,
  };
};

type LoginDeps = {
  readonly telegramSdk: "failed" | "loading" | "ready";
  readonly retryTelegram: () => Promise<void>;
  readonly setBlock: (next: ChatBlock | null) => void;
  readonly setQuestionLimit: (limit: number | undefined, expiresAt: number) => void;
  readonly setDegraded: (next: ChatDegraded) => void;
  readonly applyLogin: (account: ChatUser, tier: ChatTier) => void;
  readonly turnstileHooks: TurnstileHooks;
};

const abortOnSessionChange = (sessionToken: null | string, controller: AbortController) =>
  subscribeAuthStorage(() => {
    if (sessionToken !== readStoredAuth().sessionToken) {
      controller.abort();
    }
  });

const applyLoginAllowance = (deps: LoginDeps, access: ChatAccess): void => {
  if (access.degraded !== null) {
    deps.setDegraded(access.degraded);
  }
  deps.setQuestionLimit(access.maxQuestionChars, access.allowanceExpiresAt);
  deps.setBlock(access.block);
};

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
        applyLoginAllowance(deps, access);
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

const describeLoginError = (error: unknown): string => {
  if (error instanceof BrowserVerificationError) {
    return error.message;
  }
  const detail = error instanceof Error ? error.message : String(error);
  return `Не удалось войти через Telegram: ${detail}`;
};

export const useTelegramAuthActions = (deps: LoginDeps) => {
  type Attempt = ({ status: "busy" } | { status: "failed"; message: string }) & {
    token: null | string;
  };
  const [attempt, setAttempt] = useState<Attempt | null>(null);
  const isLoginBusy = attempt?.status === "busy";
  const { checkLogin, ...verification } = useLoginCheck(deps);
  const { checkingLogin } = verification;
  const login = useCallback(
    async (onLogin: (account: ChatUser) => void): Promise<void> => {
      if (isLoginBusy || checkingLogin || deps.telegramSdk === "loading") {
        return;
      }
      if (deps.telegramSdk === "failed") {
        await deps.retryTelegram();
        return;
      }
      const { sessionToken } = readStoredAuth();
      setAttempt({ token: sessionToken, status: "busy" });
      try {
        const res = await loginViaTelegram(deps.turnstileHooks);
        onLogin(res.user);
        deps.applyLogin(res.user, res.tier);
      } catch (error) {
        setAttempt(
          error instanceof TelegramLoginCancelled
            ? null
            : { token: sessionToken, status: "failed", message: describeLoginError(error) },
        );
        return;
      }
      setAttempt(null);
      await checkLogin();
    },
    [checkingLogin, checkLogin, deps, isLoginBusy],
  );

  return {
    ...verification,
    isLoginBusy: isLoginBusy || checkingLogin || deps.telegramSdk === "loading",
    loginError:
      attempt?.status === "failed" && attempt.token === readStoredAuth().sessionToken
        ? attempt.message
        : null,
    telegramLoadFailed: deps.telegramSdk === "failed",
    login,
  };
};

export const useCopyFeedback = () => {
  const [isCopied, setIsCopied] = useState(false);
  const timerRef = useRef<null | ReturnType<typeof globalThis.setTimeout>>(null);

  useEffect(
    () => () => {
      if (timerRef.current !== null) {
        globalThis.clearTimeout(timerRef.current);
      }
    },
    [],
  );

  const copyText = useCallback(async (text: string): Promise<void> => {
    await navigator.clipboard.writeText(text);
    setIsCopied(true);
    if (timerRef.current !== null) {
      globalThis.clearTimeout(timerRef.current);
    }
    timerRef.current = globalThis.setTimeout(() => {
      setIsCopied(false);
    }, 1800);
  }, []);

  return { copyText, isCopied };
};
