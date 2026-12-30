import { useCallback, useLayoutEffect, useRef, useState } from "react";

import { fetchTelegramCodeBot } from "#web/api/chat/client.ts";
import { readLoginKey, subscribeAuthStorage } from "#web/api/chat/storage.ts";
import { failureDetail } from "#web/domain/failure.ts";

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
