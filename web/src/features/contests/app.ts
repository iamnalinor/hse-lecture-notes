import type { EjudgeAccountSnapshot } from "@iamnalinor/better-judge/provider-ejudge";
import type { QueryClient } from "@tanstack/react-query";

import { passwordCredentialStore } from "@iamnalinor/better-judge/auth";
import {
  type ContestRef,
  type ContestSession,
  isProviderError,
  withAdapters,
} from "@iamnalinor/better-judge/contract";
import { createRunner, type LocalRunner } from "@iamnalinor/better-judge/runner";
import { BJ_QUERY_PREFIX, type ContestApp, createContestApp } from "@iamnalinor/better-judge/ui";
import { reactRouterAdapter } from "@iamnalinor/better-judge/ui/react-router";

import { awaitWithSignal } from "#web/api/chat/abort.ts";
import { CONTESTS_SEGMENT } from "#web/domain/paths.ts";

import type { WsproxyTransport } from "./wsproxy/contract.ts";

import { groupQueryScope, isGroupQuery, refreshGroupQueries } from "./hse-adapter/group-queries.ts";
import { createHseAdapter } from "./hse-adapter/hse-adapter.ts";
import { contestInstance } from "./instance.ts";
import { createProviderWithRestoreDiagnostics } from "./restore-diagnostics.ts";
import { runnerWithDiagnostics } from "./runner-diagnostic.ts";
import { createSavedAccount } from "./saved-sessions.ts";
import { createContestTransport } from "./transport.ts";

/** The screens and the header controls link inside the section relative to this base. */
export const contestRouter = reactRouterAdapter(`/${CONTESTS_SEGMENT}`);

type RestoreResult =
  | { readonly phase: "failed"; readonly summary: string; readonly timedOut: boolean }
  | { readonly phase: "ready" };

type Runtime = {
  readonly app: ContestApp;
  readonly continueToLogin: () => void;
  readonly isRestored: () => boolean;
  readonly loadTitle: (ref: ContestRef, signal: AbortSignal) => Promise<null | string>;
  readonly refreshGroup: (contestId: string | undefined) => void;
  readonly restore: () => Promise<RestoreResult>;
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

const shareRestore = (
  app: ContestApp,
  errorMessage: (error: unknown, deadline?: string) => string,
): Pick<Runtime, "continueToLogin" | "isRestored" | "restore"> => {
  let pending: Promise<RestoreResult> | undefined;
  let isRestored = false;
  const ready: RestoreResult = { phase: "ready" };
  const restore = async (): Promise<RestoreResult> => {
    const signal = AbortSignal.timeout(15_000);
    try {
      if (app.account !== undefined) {
        await awaitWithSignal(app.account.restore(signal), signal);
      }
      isRestored = true;
      return ready;
    } catch (error) {
      pending = undefined;
      const isDeadlineReached = error === signal.reason;
      return {
        phase: "failed",
        summary: `Восстановление входа · ${errorMessage(error, isDeadlineReached ? "лимит 15 с" : undefined)}`,
        timedOut: isDeadlineReached || (isProviderError(error) && error.kind === "timeout"),
      };
    }
  };
  return {
    continueToLogin: () => {
      isRestored = true;
      pending = Promise.resolve(ready);
    },
    isRestored: () => isRestored,
    restore: () => (pending ??= restore()),
  };
};

const makeRunner = (): LocalRunner =>
  runnerWithDiagnostics(createRunner({ assetsBaseUrl: `${import.meta.env.BASE_URL}bj/runner/` }));

const create = (queryClient: QueryClient): Runtime => {
  const instance = contestInstance();
  const hse = createHseAdapter();
  const groupScope = groupQueryScope(instance);
  // The site's client throws a query's error to the route's error page; the contest screens draw their own.
  queryClient.setQueryDefaults([BJ_QUERY_PREFIX], {
    ...(hse.matches(instance) && {
      refetchOnReconnect: ({ queryKey, options }) =>
        options.networkMode !== "always" && !isGroupQuery(queryKey, groupScope),
    }),
    retry: (failureCount, error) => failureCount < 1 && isProviderError(error) && error.retryable,
    throwOnError: false,
  });
  const transport = createContestTransport();
  const runner = makeRunner();
  const saved = createSavedAccount(instance);
  const staged = new WeakMap<EjudgeAccountSnapshot["user"], EjudgeAccountSnapshot>();
  const { message, provider } = createProviderWithRestoreDiagnostics({
    transport,
    shouldDeferAccountDiscovery: true,
    shouldSkipStandings: hse.matches,
    accountSnapshots: {
      load: saved.load,
      forget: saved.forget,
      stage: (snapshot) => {
        staged.set(snapshot.user, snapshot);
      },
    },
  });
  const base = createContestApp({
    credentials: passwordCredentialStore(),
    instance,
    provider: withAdapters(provider, [
      hse,
      // HSE does not display deadlines. Keep eJudge's own per-problem submission permissions.
      {
        id: "hse-hide-deadlines",
        matches: () => true,
        decorate: (session) => {
          const { deadlines: _deadlines, ...properties } =
            Object.getOwnPropertyDescriptors(session);
          return Object.defineProperties({}, properties) as ContestSession;
        },
      },
    ]),
    queryClient,
    runner,
  });
  const unsubscribe = base.subscribeSessions(() => {
    const user = base.account?.getUser();
    if (user === undefined) {
      return;
    }
    const snapshot = staged.get(user);
    if (snapshot === undefined) {
      return;
    }

    staged.delete(user);
    saved.remember(snapshot);
  });
  const app: ContestApp = {
    ...base,
    dispose: () => {
      unsubscribe();
      base.dispose();
    },
  };
  const refreshGroup: Runtime["refreshGroup"] = (contestId) => {
    const user = app.account?.getUser();
    if (user !== undefined && hse.isGroupExpired(instance, user)) {
      void refreshGroupQueries(queryClient, groupScope, { userId: user.id, contestId });
    }
  };
  return {
    app,
    loadTitle: (ref, signal) => hse.loadTitle(ref, transport, signal),
    refreshGroup,
    ...shareRestore(app, message),
    runner,
    transport,
  };
};

/**
One app for the page's whole life: the header's controls and the screens are under one provider, so a session
survives leaving the section and coming back. `queryClient` is the site's; the first one passed is kept.
*/
export const getContestRuntime = (queryClient: QueryClient): Runtime => {
  if (state.runtime === undefined) {
    state.runtime = create(queryClient);
    globalThis.addEventListener("pagehide", (event) => {
      // A page kept in the back/forward cache comes back alive.
      if (!event.persisted) {
        disposeContestApp();
      }
    });
  }
  return state.runtime;
};

if (import.meta.hot !== undefined) {
  import.meta.hot.dispose(disposeContestApp);
}
