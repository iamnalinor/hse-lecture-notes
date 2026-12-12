import { ContestAppProvider, Toaster } from "@iamnalinor/better-judge/ui";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Outlet, useLocation } from "react-router";

import { getChatEnvConfig } from "#web/api/chat/http.ts";
import { warmupChatWidgets } from "#web/api/chat/widgets.ts";
import { paths } from "#web/domain/paths.ts";
import { captchaHooks } from "#web/shared/captcha/captcha-hooks.ts";

import { contestRouter, getContestRuntime } from "./app.ts";
import "./contests.css";
import { contestIdOf, HeaderControls } from "./header-controls.tsx";

const LOGIN = `${paths.contests()}login`;

const Frame = () => {
  const { pathname } = useLocation();
  const isLogin = pathname.replace(/\/$/u, "") === LOGIN.replace(/\/$/u, "");
  return (
    <>
      <HeaderControls contestId={contestIdOf(pathname)} hasAccount={!isLogin} />
      {isLogin ? (
        <div className="flex flex-1 flex-col [&>main]:py-8!">
          <Outlet />
        </div>
      ) : (
        <Outlet />
      )}
      <Toaster />
    </>
  );
};

/** The section's frame: the one app for the header's controls and the screens, and the toasts. */
export const Component = () => {
  const runtime = getContestRuntime(useQueryClient());
  const [phase, setPhase] = useState<"failed" | "loading" | "ready">("loading");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    // The browser check is ready before the first request needs an allowance; none is asked for here.
    warmupChatWidgets(getChatEnvConfig().turnstileSiteKey, captchaHooks);
    let isActive = true;
    const start = async (): Promise<void> => {
      const isSuccess = await runtime.restore();
      if (isActive) {
        setPhase(isSuccess ? "ready" : "failed");
      }
    };
    void start();
    return () => {
      isActive = false;
    };
  }, [runtime, attempt]);
  if (phase === "failed") {
    return (
      <div className="m-auto flex flex-col items-center gap-4 p-6">
        <p role="alert">
          Не удалось проверить сохраненный вход в eJudge. Проверь соединение и попробуй еще раз.
        </p>
        <button
          className="rounded-md border border-rule px-4 py-2"
          onClick={() => {
            setPhase("loading");
            setAttempt((value) => value + 1);
          }}
          type="button"
        >
          Повторить
        </button>
        <button
          className="underline"
          onClick={() => {
            setPhase("ready");
          }}
          type="button"
        >
          Продолжить без восстановления
        </button>
      </div>
    );
  }
  if (phase === "loading") {
    return (
      <p className="p-6 text-muted" role="status">
        Восстанавливаем сессию…
      </p>
    );
  }
  return (
    <ContestAppProvider app={runtime.app} router={contestRouter}>
      <Frame />
    </ContestAppProvider>
  );
};
