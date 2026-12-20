import type { QueryClient } from "@tanstack/react-query";

import { createSilentAccountReauth, passwordCredentialStore } from "@iamnalinor/better-judge/auth";
import {
  type ContestRef,
  isProviderError,
  type SiteAdapter,
  withAdapters,
} from "@iamnalinor/better-judge/contract";
import { createWebStorageAccountStore } from "@iamnalinor/better-judge/provider-ejudge";
import { createRunner, type LocalRunner } from "@iamnalinor/better-judge/runner";
import { BJ_QUERY_PREFIX, type ContestApp, createContestApp } from "@iamnalinor/better-judge/ui";
import { reactRouterAdapter } from "@iamnalinor/better-judge/ui/react-router";

import { awaitWithSignal } from "#web/api/chat/abort.ts";
import { CONTESTS_SEGMENT } from "#web/domain/paths.ts";

import type { WsproxyTransport } from "./wsproxy/contract.ts";

import { bindCatalogCache } from "./catalog-cache.ts";
import { groupQueryScope, isGroupQuery, refreshGroupQueries } from "./hse-adapter/group-queries.ts";
import { createHseAdapter } from "./hse-adapter/hse-adapter.ts";
import { contestInstance } from "./instance.ts";
import { createProviderWithRestoreDiagnostics } from "./restore-diagnostics.ts";
import { runnerWithDiagnostics } from "./runner-diagnostic.ts";
import { contestAccountStorageKey } from "./saved-sessions.ts";
import { createContestTransport } from "./transport.ts";

/** The screens and the header controls link inside the section relative to this base. */
export const contestRouter = reactRouterAdapter(`/${CONTESTS_SEGMENT}`);

type RestoreResult =
  | {
      readonly phase: "failed";
      readonly retryAt: number | undefined;
      readonly summary: string;
      readonly timedOut: boolean;
    }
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

const state: { hasPageHideListener: boolean; runtime: Runtime | undefined } = {
  hasPageHideListener: false,
  runtime: undefined,
};

/** The host owns the runner and the transport: they go when the app does. */
export const disposeContestApp = (): void => {
  state.runtime?.app.dispose();
  state.runtime?.runner.dispose();
  state.runtime?.transport.dispose();
  state.runtime = undefined;
};

const shareRestore = ({
  app,
  errorMessage,
  errorRetryAt,
  onClearSaved,
}: {
  readonly app: ContestApp;
  readonly errorMessage: (error: unknown, deadline?: string) => string;
  readonly errorRetryAt: (error: unknown) => number | undefined;
  readonly onClearSaved: () => void;
}): Pick<Runtime, "continueToLogin" | "isRestored" | "restore"> => {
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
        retryAt: isDeadlineReached ? undefined : errorRetryAt(error),
        summary: errorMessage(error, isDeadlineReached ? "15 s timeout" : undefined),
        timedOut: isDeadlineReached || (isProviderError(error) && error.kind === "timeout"),
      };
    }
  };
  return {
    continueToLogin: () => {
      onClearSaved();
      isRestored = true;
      pending = Promise.resolve(ready);
    },
    isRestored: () => isRestored,
    restore: () => (pending ??= restore()),
  };
};

const makeRunner = (): LocalRunner =>
  runnerWithDiagnostics(createRunner({ assetsBaseUrl: `${import.meta.env.BASE_URL}bj/runner/` }));

/**
A stand build names its eJudge in `VITE_CONTESTS_EJUDGE_ORIGIN` (the CI contests job sets it for `bun run
build`): the adapter then matches the stand origin and runs its HSE reads and graceful fallbacks against the
Docker seed. Production never sets the variable, so a production bundle keeps `undefined` and the wiring below
is exactly what it has always been. The instance stays `contest.solutions` in every build (`contestInstance`).
*/
const rawStandTestOrigin: string | undefined = import.meta.env.VITE_CONTESTS_EJUDGE_ORIGIN;
const standTestOrigin: string | undefined =
  rawStandTestOrigin === undefined || rawStandTestOrigin.trim() === ""
    ? undefined
    : rawStandTestOrigin;

/**
exactOptionalPropertyTypes forbids `catalog: undefined`, so the stand entry drops the strict catalog property:
the stand has no `/hse/` pages behind the relay and it would refuse every sign-in there. The graceful paths
(contest titles, session decoration) still read `/hse/`; a production `/hse/` outage keeps the catalog error
panel. Without a test origin the adapter goes in unchanged.
*/
export const hseAdapterEntry = (hse: SiteAdapter, testOrigin: string | undefined): SiteAdapter => {
  if (testOrigin === undefined || testOrigin.trim() === "") {
    return hse;
  }
  const { catalog: _catalog, ...entry } = hse;
  return entry;
};

const ignoreSyncRejection = async (task: Promise<unknown> | undefined): Promise<void> => {
  try {
    await task;
  } catch {
    // Cross-tab account sync is best-effort; foreground actions handle auth errors.
  }
};

const bindContestListeners = ({
  base,
  saved,
  instance,
  queryClient,
  transport,
}: {
  readonly base: ContestApp;
  readonly saved: ReturnType<typeof createWebStorageAccountStore>;
  readonly instance: ReturnType<typeof contestInstance>;
  readonly queryClient: QueryClient;
  readonly transport: WsproxyTransport;
}): (() => void) => {
  const catalogCache = bindCatalogCache(queryClient, instance, saved.load(instance)?.user.id);
  const unsubscribe = base.subscribeSessions(() => {
    const user = base.account?.getUser();
    if (user === undefined) {
      return;
    }
    saved.accept(user);
    catalogCache.hydrateUser(user.id);
  });
  const unsubscribeStorage = saved.subscribeExternalChange(() => {
    const nextSaved = saved.load(instance);
    const currentUser = base.account?.getUser();
    if (nextSaved === undefined && currentUser !== undefined) {
      void ignoreSyncRejection(base.logoutAll());
    } else if (nextSaved !== undefined && nextSaved.user.id !== currentUser?.id) {
      void ignoreSyncRejection(base.account?.restore());
    }
  });
  const onPageShow = (event: PageTransitionEvent): void => {
    if (event.persisted) {
      void transport.recycle();
    }
  };
  globalThis.addEventListener("pageshow", onPageShow);
  return () => {
    catalogCache.dispose();
    unsubscribe();
    unsubscribeStorage();
    globalThis.removeEventListener("pageshow", onPageShow);
  };
};

const create = (queryClient: QueryClient): Runtime => {
  const instance = contestInstance();
  const hse = createHseAdapter(
    standTestOrigin === undefined ? {} : { testOrigin: standTestOrigin },
  );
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
  const saved = createWebStorageAccountStore({
    storageKey: contestAccountStorageKey(instance),
  });
  const credentials = passwordCredentialStore();
  const { message, provider, retryAt } = createProviderWithRestoreDiagnostics({
    transport,
    shouldDeferAccountDiscovery: true,
    shouldSkipStandings: hse.matches,
    accountSnapshots: saved,
  });
  const adaptedProvider = withAdapters(provider, [hseAdapterEntry(hse, standTestOrigin)]);
  const base = createContestApp({
    credentials,
    instance,
    onAccountExpired: createSilentAccountReauth({
      credentials,
      provider: adaptedProvider,
    }),
    provider: adaptedProvider,
    queryClient,
    runner,
  });
  const unbind = bindContestListeners({
    base,
    saved,
    instance,
    queryClient,
    transport,
  });
  const app: ContestApp = {
    ...base,
    dispose: () => {
      unbind();
      base.dispose();
    },
  };
  const refreshGroup: Runtime["refreshGroup"] = (contestId) => {
    const user = app.account?.getUser();
    if (user !== undefined && hse.isGroupExpired(instance, user)) {
      void refreshGroupQueries(queryClient, groupScope, {
        userId: user.id,
        contestId,
      });
    }
  };
  return {
    app,
    loadTitle: (ref, signal) => hse.loadTitle(ref, transport, signal),
    refreshGroup,
    ...shareRestore({
      app,
      errorMessage: message,
      errorRetryAt: retryAt,
      onClearSaved: saved.clear,
    }),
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
    if (!state.hasPageHideListener) {
      state.hasPageHideListener = true;
      globalThis.addEventListener("pagehide", (event) => {
        // A page kept in the back/forward cache comes back alive.
        if (!event.persisted) {
          disposeContestApp();
        }
      });
    }
  }
  return state.runtime;
};

if (import.meta.hot !== undefined) {
  import.meta.hot.dispose(disposeContestApp);
}
