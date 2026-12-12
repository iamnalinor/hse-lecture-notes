import type { QueryClient } from "@tanstack/react-query";

import { passwordCredentialStore } from "@iamnalinor/better-judge/auth";
import { isProviderError } from "@iamnalinor/better-judge/contract";
import { createEjudgeProvider } from "@iamnalinor/better-judge/provider-ejudge";
import { createRunner, type LocalRunner } from "@iamnalinor/better-judge/runner";
import { BJ_QUERY_PREFIX, type ContestApp, createContestApp } from "@iamnalinor/better-judge/ui";
import { reactRouterAdapter } from "@iamnalinor/better-judge/ui/react-router";

import { CONTESTS_SEGMENT } from "#web/domain/paths.ts";

import type { WsproxyTransport } from "./wsproxy/contract.ts";

import { createContestTransport } from "./transport.ts";

/** The screens and the header controls link inside the section relative to this base. */
export const contestRouter = reactRouterAdapter(`/${CONTESTS_SEGMENT}`);

type Runtime = {
  readonly app: ContestApp;
  readonly runner: LocalRunner;
  readonly transport: WsproxyTransport;
};

const state: { runtime: Runtime | undefined } = { runtime: undefined };

/** The host owns the runner and the transport: they go when the app does. */
export const disposeContestApp = (): void => {
  state.runtime?.app.dispose();
  state.runtime?.runner.dispose();
  state.runtime?.transport.dispose();
  state.runtime = undefined;
};

const create = (queryClient: QueryClient): Runtime => {
  // The site's client throws query errors to the route's error page; the contest screens draw their own.
  queryClient.setQueryDefaults([BJ_QUERY_PREFIX], {
    retry: (failureCount, error) => failureCount < 1 && isProviderError(error) && error.retryable,
    throwOnError: false,
  });
  const transport = createContestTransport();
  const runner = createRunner({ assetsBaseUrl: `${import.meta.env.BASE_URL}bj/runner/` });
  const app = createContestApp({
    credentials: passwordCredentialStore(),
    instance: { entryPath: "/cgi-bin/new-client", origin: "https://contest.solutions" },
    provider: createEjudgeProvider({ transport }),
    queryClient,
    runner,
  });
  return { app, runner, transport };
};

/**
One app for the whole page load: the header controls and the screens share it, so a session survives
leaving the section and coming back. `queryClient` is the site's, the first one passed wins.
*/
export const getContestApp = (queryClient: QueryClient): ContestApp => {
  if (state.runtime === undefined) {
    state.runtime = create(queryClient);
    globalThis.addEventListener("pagehide", (event) => {
      // A page kept in the back/forward cache comes back alive.
      if (!event.persisted) {
        disposeContestApp();
      }
    });
  }
  return state.runtime.app;
};

if (import.meta.hot !== undefined) {
  import.meta.hot.dispose(disposeContestApp);
}
