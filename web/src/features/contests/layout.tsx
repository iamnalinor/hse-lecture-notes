import { ConnectionBanner, ContestAppProvider, Toaster } from "@iamnalinor/better-judge/ui";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { Outlet } from "react-router";

import { getChatEnvConfig } from "#web/api/chat/http.ts";
import { warmupChatWidgets } from "#web/api/chat/widgets.ts";
import { captchaHooks } from "#web/shared/captcha/captcha-hooks.ts";

import { contestRouter, getContestApp } from "./app.ts";
import "./contests.css";

/** The section's frame: the one app for its screens, the connection notice under the header, the toasts. */
export const Component = () => {
  const app = getContestApp(useQueryClient());
  useEffect(() => {
    // The browser check is ready before the first request needs an allowance; none is requested here.
    warmupChatWidgets(getChatEnvConfig().turnstileSiteKey, captchaHooks);
  }, []);
  return (
    <ContestAppProvider app={app} router={contestRouter}>
      <ConnectionBanner />
      <Outlet />
      <Toaster />
    </ContestAppProvider>
  );
};
