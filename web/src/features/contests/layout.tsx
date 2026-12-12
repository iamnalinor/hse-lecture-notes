import {
  Button,
  ContestAppProvider,
  ErrorPanel,
  LAYOUT_PAGE,
  preloadMonaco,
  Toaster,
} from "@iamnalinor/better-judge/ui";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Outlet, useLocation } from "react-router";

import { getChatEnvConfig } from "#web/api/chat/http.ts";
import { warmupChatWidgets } from "#web/api/chat/widgets.ts";
import { paths } from "#web/domain/paths.ts";
import { captchaHooks } from "#web/shared/captcha/captcha-hooks.ts";

import { contestRouter, getContestRuntime } from "./app.ts";
import { contestIdOf, HeaderControls } from "./header-controls.tsx";
import "./contests.css";
import { ScreenSkeleton } from "./loading.tsx";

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
    preloadMonaco();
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
      <main className={LAYOUT_PAGE}>
        <ErrorPanel
          actions={
            <Button
              onClick={() => {
                setPhase("loading");
                setAttempt((value) => value + 1);
              }}
              variant="primary"
            >
              Повторить
            </Button>
          }
          description="Проверь соединение и попробуй еще раз."
          title="Не удалось восстановить вход"
        />
      </main>
    );
  }
  if (phase === "loading") {
    return <ScreenSkeleton />;
  }
  return (
    <ContestAppProvider app={runtime.app} router={contestRouter}>
      <Frame />
    </ContestAppProvider>
  );
};
