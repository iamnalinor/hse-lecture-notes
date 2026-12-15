import { resolveQuestionLimit } from "#web/domain/chat/model.ts";

import { awaitWithSignal } from "./abort.ts";
import {
  type AllowanceRateLimit,
  canReusePendingAllowance,
  type ChatAccess,
  createDefaultRateLimit,
  createOriginRateLimit,
  maybeScheduleBackgroundAllowance,
  readCachedAccess,
} from "./allowance-rate-limit.ts";
import { apiJson, getChatEnvConfig } from "./http.ts";
import { parseAllowanceResponse } from "./response-schemas.ts";
import { assertSameSession, readStoredAuth, replaceChatAuth, withChatLock } from "./storage.ts";
import {
  getBrowserFingerprint,
  requestSilentTurnstileToken,
  requestTurnstileToken,
  subscribeTurnstileCancellation,
  type TurnstileHooks,
} from "./widgets.ts";

export {
  BrowserVerificationError,
  type ChatAccess,
  describeAllowanceError,
} from "./allowance-rate-limit.ts";

type AllowanceScope = {
  readonly apiOrigin?: string;
  readonly rateLimit: AllowanceRateLimit;
  readonly state: {
    cachedAccess: ChatAccess | null;
    lastProactiveToken?: string;
    relayRetryAt?: number;
    pending: null | PendingAllowance;
  };
};

const defaultScope: AllowanceScope = {
  rateLimit: createDefaultRateLimit(),
  state: { cachedAccess: null, pending: null },
};
const alternateScopes = new Map<string, AllowanceScope>();

const allowanceScope = (apiOrigin?: string): AllowanceScope => {
  if (apiOrigin === undefined) {
    return defaultScope;
  }
  const existing = alternateScopes.get(apiOrigin);
  if (existing !== undefined) {
    return existing;
  }
  const scope: AllowanceScope = {
    apiOrigin,
    rateLimit: createOriginRateLimit(),
    state: { cachedAccess: null, pending: null },
  };
  alternateScopes.set(apiOrigin, scope);
  return scope;
};

const readScopedCachedAccess = (scope: AllowanceScope): ChatAccess | null => {
  if (scope.apiOrigin === undefined) {
    return readCachedAccess();
  }
  const cached = scope.state.cachedAccess;
  return cached !== null && cached.allowanceExpiresAt > Date.now() + 60_000 ? cached : null;
};

type AccessContext = {
  readonly scope: AllowanceScope;
  readonly refreshFor: string | undefined;
  readonly proactiveFor: string | undefined;
  readonly hooks: TurnstileHooks;
  readonly sessionToken: null | string;
  readonly signal: AbortSignal;
};

const assertAccessSession = (context: AccessContext): void => {
  if (context.scope.apiOrigin === undefined) {
    assertSameSession(context.sessionToken);
  }
};

const postAllowance = async (context: AccessContext) => {
  const isSilent = context.proactiveFor !== undefined && context.refreshFor === undefined;
  const requestToken = isSilent ? requestSilentTurnstileToken : requestTurnstileToken;
  const verification = Promise.all([
    requestToken(getChatEnvConfig().turnstileSiteKey, context.hooks, context.signal),
    getBrowserFingerprint(),
  ]);
  const [token, fingerprint] = await awaitWithSignal(verification, context.signal);
  context.signal.throwIfAborted();
  assertAccessSession(context);
  const { apiOrigin, state } = context.scope;
  const browserToken =
    apiOrigin === undefined ? readStoredAuth().browserToken : state.cachedAccess?.browserToken;
  // The response plants the first-party cookie of the eJudge relay: the browser has to keep it.
  const res = await apiJson(
    "/v1/allowance",
    {
      body: JSON.stringify({
        browserToken: browserToken ?? undefined,
        fingerprint,
        sessionToken: context.sessionToken ?? undefined,
        turnstileToken: token,
      }),
      headers: { "Content-Type": "application/json" },
      method: "POST",
      signal: context.signal,
    },
    { credentials: "include", ...(apiOrigin !== undefined && { apiOrigin }) },
  );
  context.signal.throwIfAborted();
  assertAccessSession(context);
  return res;
};

const requestScopedAllowance = async (context: AccessContext) => {
  context.scope.rateLimit.assertOver();
  // A browser blocking cookies must not run a new challenge on every failed read.
  const { state } = context.scope;
  if (context.refreshFor !== undefined && Date.now() < (state.relayRetryAt ?? 0)) {
    throw new Error("Relay cookie unavailable");
  }
  const res = await postAllowance(context);
  if (!res.ok) {
    return context.scope.rateLimit.fail(res);
  }
  const access = parseAllowanceResponse(res.data);
  if (context.refreshFor !== undefined) {
    state.relayRetryAt = Date.now() + 60_000;
  }
  return access;
};

const refreshAllowance = async (context: AccessContext): Promise<ChatAccess> =>
  await withChatLock(
    context.scope.apiOrigin === undefined
      ? "browser-token-init"
      : `browser-token-init:${context.scope.apiOrigin}`,
    async () => {
      context.signal.throwIfAborted();
      assertAccessSession(context);
      const cached = readScopedCachedAccess(context.scope);
      const shouldBypassCached =
        cached !== null &&
        (cached.allowanceToken === context.refreshFor ||
          cached.allowanceToken === context.proactiveFor);
      if (cached !== null && !shouldBypassCached) {
        return cached;
      }
      const data = await requestScopedAllowance(context);
      const { apiOrigin, state } = context.scope;
      if (apiOrigin !== undefined) {
        state.cachedAccess = data;
        return data;
      }
      const maxQuestionChars = resolveQuestionLimit(
        data.maxQuestionChars,
        readStoredAuth().maxQuestionChars,
      );
      await replaceChatAuth(context.sessionToken, {
        sessionToken: data.user === null ? null : context.sessionToken,
        browserToken: data.browserToken,
        tier: data.tier,
        user: data.user,
        allowanceToken: data.allowanceToken,
        maxQuestionChars,
        allowanceExpiresAt: data.allowanceExpiresAt,
      });
      assertSameSession(context.sessionToken);
      return { ...data, maxQuestionChars };
    },
    context.signal,
  );

type PendingAllowance = {
  readonly controller: AbortController;
  readonly promise: Promise<ChatAccess>;
  readonly sessionToken: null | string;
  readonly refreshFor: string | undefined;
  readonly isProactive: boolean;
  readonly consumers: Set<symbol>;
};

const startAllowance = (context: Omit<AccessContext, "signal">): PendingAllowance => {
  const controller = new AbortController();
  const timer = globalThis.setTimeout(() => {
    controller.abort(new Error("Browser verification timed out"));
  }, 120_000);
  const unsubscribe = subscribeTurnstileCancellation(() => {
    controller.abort(new Error("Turnstile cancelled"));
  });
  const promise = finishAllowance({ ...context, signal: controller.signal }, () => {
    globalThis.clearTimeout(timer);
    unsubscribe();
  });
  return {
    controller,
    promise,
    sessionToken: context.sessionToken,
    refreshFor: context.refreshFor,
    isProactive: context.proactiveFor !== undefined && context.refreshFor === undefined,
    consumers: new Set(),
  };
};

const finishAllowance = async (
  context: AccessContext,
  cleanup: () => void,
): Promise<ChatAccess> => {
  try {
    return await awaitWithSignal(refreshAllowance(context), context.signal);
  } finally {
    cleanup();
  }
};

const acquireAllowance = (
  scope: AllowanceScope,
  hooks: TurnstileHooks,
  options: { readonly proactiveFor?: string; readonly refreshFor?: string } = {},
): PendingAllowance => {
  const sessionToken = scope.apiOrigin === undefined ? readStoredAuth().sessionToken : null;
  const { state } = scope;
  const isProactive = options.proactiveFor !== undefined && options.refreshFor === undefined;
  const shared = canReusePendingAllowance(state.pending, {
    isProactive,
    refreshFor: options.refreshFor,
    sessionToken,
  })
    ? state.pending
    : startAllowance({
        scope,
        hooks,
        sessionToken,
        refreshFor: options.refreshFor,
        proactiveFor: options.proactiveFor,
      });
  if (!isProactive || state.pending === null || state.pending.isProactive) {
    state.pending = shared;
  }
  return shared;
};

const releaseAllowance = (scope: AllowanceScope, shared: PendingAllowance): void => {
  if (shared.consumers.size > 0) {
    return;
  }

  shared.controller.abort(new Error("Turnstile cancelled"));
  const { state } = scope;
  if (state.pending === shared) {
    state.pending = null;
  }
};

/** Coalesces callers in this tab, then checks the cache again under the cross-tab lock. */
export const ensureChatAllowance = async (
  hooks: TurnstileHooks,
  options: {
    readonly apiOrigin?: string;
    readonly signal?: AbortSignal;
    readonly onChecking?: () => void;
    readonly refreshFor?: string;
  } = {},
): Promise<ChatAccess> => {
  options.signal?.throwIfAborted();
  const scope = allowanceScope(options.apiOrigin);
  const cached = readScopedCachedAccess(scope);
  if (cached !== null && cached.allowanceToken !== options.refreshFor) {
    maybeScheduleBackgroundAllowance({
      allowanceExpiresAt: cached.allowanceExpiresAt,
      hasPending:
        scope.state.pending !== null || scope.state.lastProactiveToken === cached.allowanceToken,
      start: () => {
        scope.state.lastProactiveToken = cached.allowanceToken;
        const shared = acquireAllowance(scope, hooks, { proactiveFor: cached.allowanceToken });
        return {
          ...shared,
          release: () => {
            releaseAllowance(scope, shared);
          },
        };
      },
    });
    return cached;
  }
  options.onChecking?.();
  const shared = acquireAllowance(scope, hooks, {
    ...(options.refreshFor !== undefined && { refreshFor: options.refreshFor }),
  });
  const consumer = Symbol();
  shared.consumers.add(consumer);
  try {
    return await awaitWithSignal(shared.promise, options.signal ?? shared.controller.signal);
  } finally {
    shared.consumers.delete(consumer);
    releaseAllowance(scope, shared);
  }
};
