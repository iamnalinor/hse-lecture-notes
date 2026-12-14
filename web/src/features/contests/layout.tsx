import {
  Button,
  ContestAppProvider,
  ERROR_PAGE_LAYOUT,
  ErrorPanel,
  parseContestPath,
  preloadMonaco,
  RetryButton,
  useAccountUser,
} from "@iamnalinor/better-judge/ui";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useLayoutEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router";

import { getChatEnvConfig } from "#web/api/chat/http.ts";
import { warmupChatWidgets } from "#web/api/chat/widgets.ts";
import { isCredentialField } from "#web/domain/credential-redaction.ts";
import { paths } from "#web/domain/paths.ts";
import { captchaHooks } from "#web/shared/captcha/captcha-hooks.ts";

import { contestRouter, getContestRuntime } from "./app.ts";
import { ContestEntrySkeleton } from "./entry-loading.tsx";
import "./contests.css";
import { HeaderControls } from "./header-controls.tsx";
import { ScreenSkeleton } from "./loading.tsx";
import { StandingsOutlet } from "./standings-outlet.tsx";

const LOGIN = `${paths.contests()}login`;

const restoreLoginUrl = ({ hash, pathname, search }: ReturnType<typeof useLocation>) => {
  if (pathname.replace(/\/$/u, "").toLowerCase() === LOGIN) {
    return `${pathname}${search}${hash}`;
  }
  const fields = [
    ...new URLSearchParams(search).keys(),
    ...new URLSearchParams(hash.slice(1)).keys(),
  ];
  // The destination is nested in a login URL. Keep the requested screen and omit credential parameters.
  const next = fields.some((field) => isCredentialField(field))
    ? pathname
    : `${pathname}${search}${hash}`;
  const params = new URLSearchParams({ next });
  return `${LOGIN}?${params}`;
};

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
  const parsed = parseContestPath(location.pathname, contestRouter.basePath);
  const contestId = "contestId" in parsed ? parsed.contestId : undefined;
  useLayoutEffect(() => {
    delete document.documentElement.dataset["judgeCatalog"];
  }, []);
  useLayoutEffect(() => {
    if (!isLogin && parsed.kind !== "runs" && parsed.kind !== "run") {
      refreshGroup(contestId);
    }
  }, [contestId, isLogin, location, parsed.kind, refreshGroup]);
  return (
    <>
      <HeaderControls contestId={contestId} hasAccount={!isLogin} loadTitle={loadTitle} />
      <StandingsOutlet />
      {isRedirectingGuest && <ContestEntrySkeleton hasAccount={false} />}
    </>
  );
};

/** The section's frame: the one app for the header's controls and the screens, and the toasts. */
export const Component = () => {
  const runtime = getContestRuntime(useQueryClient());
  const location = useLocation();
  const navigate = useNavigate();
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
      <main className={ERROR_PAGE_LAYOUT}>
        <ErrorPanel
          actions={
            <>
              <RetryButton
                {...(restore.retryAt !== undefined && { retryAt: restore.retryAt })}
                onClick={() => {
                  setRestore({ phase: "loading" });
                  setAttempt((value) => value + 1);
                }}
                variant="secondary"
              />
              <Button
                onClick={async () => {
                  await navigate(restoreLoginUrl(location), { replace: true });
                  runtime.continueToLogin();
                  setRestore({ phase: "ready" });
                }}
                variant="primary"
              >
                Войти заново
              </Button>
            </>
          }
          summary={restore.summary}
          title={restore.timedOut ? "Таймаут запроса к серверу" : "Не удалось восстановить вход"}
        />
      </main>
    );
  }
  if (restore.phase === "loading") {
    return <ScreenSkeleton />;
  }
  return (
    <ContestAppProvider
      app={runtime.app}
      formatTitle={(title) => `${title} — Конспекты ФКН`}
      router={contestRouter}
    >
      <Frame loadTitle={runtime.loadTitle} refreshGroup={runtime.refreshGroup} />
    </ContestAppProvider>
  );
};
