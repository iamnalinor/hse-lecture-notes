import { useCallback, useLayoutEffect, useRef, useState } from "react";

import type { TurnstileHooks } from "#web/api/chat/widgets.ts";

import { fetchTelegramCodeBot, verifyBrowserTokenForCodeLogin } from "#web/api/chat/client.ts";
import { readLoginKey, readStoredAuth, subscribeAuthStorage } from "#web/api/chat/storage.ts";
import { failureDetail } from "#web/domain/failure.ts";

const runQuietly = async (work: Promise<void>): Promise<void> => {
  try {
    await work;
  } catch {
    // Background verification errors surface only if explicit submission still needs a token.
  }
};

export const useBackgroundBrowserCheck = (turnstileHooks: TurnstileHooks) => {
  const pendingRef = useRef<null | Promise<void>>(null);

  const start = useCallback(
    (signal: AbortSignal): void => {
      const work = verifyBrowserTokenForCodeLogin(turnstileHooks, signal);
      pendingRef.current = work;
      void runQuietly(work);
    },
    [turnstileHooks],
  );

  const ensure = useCallback(
    async (signal: AbortSignal): Promise<void> => {
      if (readStoredAuth().browserToken !== null) {
        return;
      }
      if (pendingRef.current !== null) {
        await runQuietly(pendingRef.current);
        if (readStoredAuth().browserToken !== null) {
          return;
        }
      }
      const fresh = verifyBrowserTokenForCodeLogin(turnstileHooks, signal);
      pendingRef.current = fresh;
      await fresh;
    },
    [turnstileHooks],
  );

  const clear = useCallback((): void => {
    pendingRef.current = null;
  }, []);

  return { clear, ensure, start };
};

export const useCodeAvailability = (
  isOpen: boolean,
  onReady: (botUsername: string, expectedLogin: null | string) => void,
) => {
  type AvailabilityState = { readonly loginKey: null | string } & (
    | { readonly status: "failed"; readonly message: string }
    | { readonly status: "loading" }
  );
  const [availability, setAvailability] = useState<AvailabilityState | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  useLayoutEffect(() => {
    if (!isOpen) {
      return;
    }
    return () => {
      if (abortRef.current === null) {
        return;
      }
      abortRef.current.abort();
      abortRef.current = null;
      setAvailability(null);
    };
  }, [isOpen]);

  useLayoutEffect(() => {
    if (availability === null) {
      return;
    }
    return subscribeAuthStorage(() => {
      if (availability.loginKey === readLoginKey()) {
        return;
      }
      abortRef.current?.abort();
      abortRef.current = null;
      setAvailability(null);
    });
  }, [availability]);

  const load = useCallback(async (): Promise<void> => {
    const expectedLogin = readLoginKey();
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setAvailability({ loginKey: expectedLogin, status: "loading" });

    try {
      const botUsername = await fetchTelegramCodeBot(controller.signal);
      if (abortRef.current === controller && readLoginKey() === expectedLogin) {
        setAvailability(null);
        onReady(botUsername, expectedLogin);
      }
    } catch (error) {
      if (abortRef.current === controller && !controller.signal.aborted) {
        setAvailability({
          loginKey: expectedLogin,
          status: "failed",
          message: `Не удалось открыть вход по коду: ${failureDetail(error)}`,
        });
      }
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
      }
    }
  }, [onReady]);

  const current = availability?.loginKey === readLoginKey() ? availability : null;
  return {
    clearError: useCallback(() => {
      setAvailability((prev) => (prev?.status === "failed" ? null : prev));
    }, []),
    error: current?.status === "failed" ? current.message : null,
    isLoading: current?.status === "loading",
    load,
  };
};
