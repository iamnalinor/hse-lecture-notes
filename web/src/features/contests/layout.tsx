import {
  Button,
  ContestAppProvider,
  ErrorPanel,
  LAYOUT_PAGE,
  preloadMonaco,
  Toaster,
  useAccountUser,
} from "@iamnalinor/better-judge/ui";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useLayoutEffect, useState } from "react";
import { useLocation } from "react-router";

import { getChatEnvConfig } from "#web/api/chat/http.ts";
import { warmupChatWidgets } from "#web/api/chat/widgets.ts";
import { paths } from "#web/domain/paths.ts";
import { captchaHooks } from "#web/shared/captcha/captcha-hooks.ts";

import { contestRouter, getContestRuntime } from "./app.ts";
import { ContestEntrySkeleton } from "./entry-loading.tsx";
import { contestIdOf, HeaderControls } from "./header-controls.tsx";
import "./contests.css";
import { ScreenSkeleton } from "./loading.tsx";
import { StandingsOutlet } from "./standings-outlet.tsx";

const LOGIN = `${paths.contests()}login`;

const Frame = ({
  loadTitle,
  refreshGroup,
}: Pick<ReturnType<typeof getContestRuntime>, "loadTitle" | "refreshGroup">) => {
  const location = useLocation();
  const path = location.pathname.replace(/\/$/u, "");
  const isLogin = path === LOGIN;
  const user = useAccountUser();
  // The catalog view returns null while it redirects guests to the login route.
  const isRedirectingGuest =
    path === paths.contests().slice(0, -1) &&
    Object.hasOwn(document.documentElement.dataset, "judgeCatalog") &&
    user === undefined;
  const contestId = contestIdOf(location.pathname);
  useLayoutEffect(() => {
    if (!isLogin && location.pathname.split("/", 4)[3] !== "runs") {
      refreshGroup(contestId);
    }
  }, [contestId, isLogin, location, refreshGroup]);
  return (
    <>
      <HeaderControls contestId={contestId} hasAccount={!isLogin} loadTitle={loadTitle} />
      <StandingsOutlet />
      {isRedirectingGuest && <ContestEntrySkeleton hasAccount={false} />}
      <Toaster />
    </>
  );
};

/** The section's frame: the one app for the header's controls and the screens, and the toasts. */
export const Component = () => {
  const runtime = getContestRuntime(useQueryClient());
  const [restore, setRestore] = useState<
    Awaited<ReturnType<typeof runtime.restore>> | { readonly phase: "loading" }
  >(() => ({ phase: runtime.isRestored() ? "ready" : "loading" }));
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    // The browser check is ready before the first request needs an allowance; none is asked for here.
    preloadMonaco();
    warmupChatWidgets(getChatEnvConfig().turnstileSiteKey, captchaHooks);
    let isActive = true;
    const start = async (): Promise<void> => {
      const result = await runtime.restore();
      if (isActive) {
        setRestore(result);
      }
    };
    void start();
    return () => {
      isActive = false;
    };
  }, [runtime, attempt]);
  if (restore.phase === "failed") {
    return (
      <main className={`${LAYOUT_PAGE} grid flex-1 items-center`}>
        <ErrorPanel
          actions={
            <Button
              onClick={() => {
                setRestore({ phase: "loading" });
                setAttempt((value) => value + 1);
              }}
              variant="primary"
            >
              Повторить
            </Button>
          }
          summary={restore.summary}
          title="Не удалось восстановить вход"
        />
      </main>
    );
  }
  if (restore.phase === "loading") {
    return <ScreenSkeleton />;
  }
  return (
    <ContestAppProvider app={runtime.app} router={contestRouter}>
      <Frame loadTitle={runtime.loadTitle} refreshGroup={runtime.refreshGroup} />
    </ContestAppProvider>
  );
};
