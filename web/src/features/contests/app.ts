import type { QueryClient } from "@tanstack/react-query";

import { passwordCredentialStore } from "@iamnalinor/better-judge/auth";
import { isProviderError, withAdapters } from "@iamnalinor/better-judge/contract";
import { createEjudgeProvider } from "@iamnalinor/better-judge/provider-ejudge";
import { createRunner, type LocalRunner } from "@iamnalinor/better-judge/runner";
import { BJ_QUERY_PREFIX, type ContestApp, createContestApp } from "@iamnalinor/better-judge/ui";
import { reactRouterAdapter } from "@iamnalinor/better-judge/ui/react-router";

import { CONTESTS_SEGMENT } from "#web/domain/paths.ts";

import type { WsproxyTransport } from "./wsproxy/contract.ts";

import { acceptedSessions } from "./accepted-sessions.ts";
import { createHseAdapter } from "./hse-adapter/hse-adapter.ts";
import { contestInstance, devDefaultContestId } from "./instance.ts";
import { createSavedSessions } from "./saved-sessions.ts";
import { createContestTransport } from "./transport.ts";

/** The screens and the header controls link inside the section relative to this base. */
export const contestRouter = reactRouterAdapter(`/${CONTESTS_SEGMENT}`);

type Runtime = {
  readonly app: ContestApp;
  readonly restore: () => Promise<boolean>;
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

const shareRestore = (restore: Runtime["restore"]): Runtime["restore"] => {
  let pending: Promise<boolean> | undefined;
  const isRestored = async () => {
    const isSuccess = await restore();
    if (!isSuccess) {
      pending = undefined;
    }
    return isSuccess;
  };
  return () => (pending ??= isRestored());
};

const create = (queryClient: QueryClient): Runtime => {
  // The site's client throws a query's error to the route's error page; the contest screens draw their own.
  queryClient.setQueryDefaults([BJ_QUERY_PREFIX], {
    retry: (failureCount, error) => failureCount < 1 && isProviderError(error) && error.retryable,
    throwOnError: false,
  });
  const transport = createContestTransport();
  const runner = createRunner({ assetsBaseUrl: `${import.meta.env.BASE_URL}bj/runner/` });
  const defaultContestId = devDefaultContestId();
  const instance = contestInstance();
  const saved = createSavedSessions(instance);
  const snapshots = acceptedSessions(saved.remember);
  const provider = createEjudgeProvider({
    transport,
    rememberSession: (snapshot) => {
      snapshots.stage(snapshot);
    },
  });
  const hse = createHseAdapter();
  const base = createContestApp({
    ...(defaultContestId !== undefined && { defaultContestId }),
    credentials: passwordCredentialStore(),
    instance,
    provider: withAdapters(provider, [hse]),
    queryClient,
    runner,
  });
  const unsubscribe = snapshots.observe(base);
  const app: ContestApp = {
    ...base,
    dispose: () => {
      unsubscribe();
      base.dispose();
    },
    logout: async (ref, signal) => {
      saved.clear(ref);
      await base.logout(ref, signal);
    },
    logoutAll: async (signal) => {
      saved.clear();
      await base.logoutAll(signal);
    },
  };
  const hasRestoredSessions = async (): Promise<boolean> => {
    const signal = AbortSignal.timeout(15_000);
    const results = await Promise.allSettled(
      saved
        .load()
        .filter((snapshot) => app.getSession(snapshot.ref) === undefined)
        .map(async (snapshot) => {
          try {
            const session = await provider.restoreSession(snapshot, signal);
            signal.throwIfAborted();
            if (state.runtime?.app === app && app.getSession(snapshot.ref) === undefined) {
              app.setSession(
                hse.matches(instance)
                  ? hse.decorate(session, {
                      instance,
                      transport: provider.transport,
                      user: session.user,
                    })
                  : session,
              );
            }
          } catch (error) {
            if (isProviderError(error) && error.kind === "sessionExpired") {
              saved.forgetExpired(snapshot);
              return;
            }
            throw error;
          }
        }),
    );
    return results.every((result) => result.status === "fulfilled");
  };
  return { app, restore: shareRestore(hasRestoredSessions), runner, transport };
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
