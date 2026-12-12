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
      <Outlet />
      <Toaster />
    </>
  );
};

/** The section's frame: the one app for the header's controls and the screens, and the toasts. */
export const Component = () => {
  const runtime = getContestRuntime(useQueryClient());
  const [ready, setReady] = useState(false);
  useEffect(() => {
    // The browser check is ready before the first request needs an allowance; none is asked for here.
    warmupChatWidgets(getChatEnvConfig().turnstileSiteKey, captchaHooks);
    const start = async (): Promise<void> => {
      await runtime.restore();
      setReady(true);
    };
    void start();
  }, [runtime]);
  if (!ready) {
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
