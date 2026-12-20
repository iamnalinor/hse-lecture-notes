import {
  BJ_QUERY_PREFIX,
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
import { canAutoDownload, type ConnectionInfo, isDesktopDevice } from "#web/domain/connection.ts";
import { isCredentialField } from "#web/domain/credential-redaction.ts";
import { paths } from "#web/domain/paths.ts";
import { captchaHooks } from "#web/shared/captcha/captcha-hooks.ts";
import { useDocumentTitle } from "#web/shared/ui/document-title.ts";

import { contestRouter, getContestRuntime } from "./app.ts";
import { scheduleEditorWarmup, warmupContestEditor } from "./editor-warmup.ts";
import { ContestEntrySkeleton } from "./entry-loading.tsx";
import "./contests.css";
import { HeaderControls } from "./header-controls.tsx";
import { ScreenSkeleton } from "./loading.tsx";
import { clearRunnerDiagnostic } from "./runner-diagnostic.ts";
import { StandingsOutlet } from "./standings-outlet.tsx";

const LOGIN = `${paths.contests()}login`;
const LIBCURL_WASM_URL = `${import.meta.env.BASE_URL}bj/curl/libcurl.wasm`;

const preloadLibcurlWasm = (): void => {
  if (
    typeof document === "undefined" ||
    document.head.querySelector("link[data-bj-curl-preload]") !== null
  ) {
    return;
  }
  const link = document.createElement("link");
  link.rel = "preload";
  link.as = "fetch";
  link.href = LIBCURL_WASM_URL;
  link.crossOrigin = "anonymous";
  link.dataset["bjCurlPreload"] = "";
  document.head.append(link);
};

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
  runner,
}: Pick<ReturnType<typeof getContestRuntime>, "loadTitle" | "refreshGroup" | "runner">) => {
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
  const queryClient = useQueryClient();
  // Keep the same downloads across route changes within eJudge.
  useEffect(() => {
    const controller = new AbortController();
    const options = {
      runner,
      preloadMonaco,
      canDownload: () => {
        const { connection } = navigator as Navigator & {
          readonly connection?: ConnectionInfo;
        };
        return canAutoDownload(connection, { isDesktop: isDesktopDevice() });
      },
      isHidden: () => document.visibilityState === "hidden",
      signal: controller.signal,
    };
    const schedule = () =>
      scheduleEditorWarmup(
        () => queryClient.isFetching({ queryKey: [BJ_QUERY_PREFIX] }) > 0,
        () => {
          void warmupContestEditor(options);
        },
      );
    let cancelIdle = schedule();
    const resume = () => {
      if (document.visibilityState !== "visible") {
        return;
      }

      cancelIdle();
      cancelIdle = schedule();
    };
    document.addEventListener("visibilitychange", resume);
    return () => {
      document.removeEventListener("visibilitychange", resume);
      cancelIdle();
      controller.abort();
    };
  }, [queryClient, runner]);
  return (
    <>
      <HeaderControls contestId={contestId} hasAccount={!isLogin} loadTitle={loadTitle} />
      <StandingsOutlet />
      {isRedirectingGuest && <ContestEntrySkeleton hasAccount={false} />}
    </>
  );
};

type SectionRestoreState =
  | Awaited<ReturnType<ReturnType<typeof getContestRuntime>["restore"]>>
  | { readonly phase: "loading" };

const useSectionRestore = (
  runtime: ReturnType<typeof getContestRuntime>,
  attempt: number,
): readonly [SectionRestoreState, (next: SectionRestoreState) => void] => {
  const [restore, setRestore] = useState<SectionRestoreState>(() => ({
    phase: runtime.isRestored() ? "ready" : "loading",
  }));
  useEffect(() => {
    preloadLibcurlWasm();
    runtime.transport.warmup?.();
    warmupChatWidgets(getChatEnvConfig().turnstileSiteKey, captchaHooks);
    let isActive = true;
    const start = async (): Promise<void> => {
      const result = await runtime.restore();
      if (!isActive) {
        return;
      }
      setRestore(result);
    };
    void start();
    return () => {
      isActive = false;
    };
  }, [runtime, attempt]);
  return [restore, setRestore] as const;
};

/** The section's frame: the one app for the header's controls and the screens, and the toasts. */
export const Component = () => {
  useDocumentTitle(undefined, "Better Judge");
  const runtime = getContestRuntime(useQueryClient());
  const location = useLocation();
  const navigate = useNavigate();
  const [attempt, setAttempt] = useState(0);
  const [restore, setRestore] = useSectionRestore(runtime, attempt);
  // A failed local run stays reported inside the section and is dropped when leaving it.
  useEffect(() => clearRunnerDiagnostic, []);
  if (restore.phase === "failed") {
    return (
      <main className={ERROR_PAGE_LAYOUT}>
        <ErrorPanel
          actions={
            <>
              <RetryButton
                {...(restore.retryAt !== undefined && {
                  retryAt: restore.retryAt,
                })}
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
    return document.documentElement.dataset["judgeCatalog"] === "guest" ? (
      <ContestEntrySkeleton hasAccount={false} />
    ) : (
      <ScreenSkeleton />
    );
  }
  return (
    <ContestAppProvider app={runtime.app} router={contestRouter}>
      <Frame
        loadTitle={runtime.loadTitle}
        refreshGroup={runtime.refreshGroup}
        runner={runtime.runner}
      />
    </ContestAppProvider>
  );
};
