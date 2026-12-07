import {
  type ChatBlock,
  type ChatDegraded,
  type ChatTier,
  type ChatUser,
  resolveQuestionLimit,
} from "#web/domain/chat/model.ts";

import { awaitWithSignal } from "./abort.ts";
import { apiJson, type ApiResult, describeApiFailure, getChatEnvConfig } from "./http.ts";
import { parseAllowanceResponse } from "./response-schemas.ts";
import {
  assertSameSession,
  readStoredAuth,
  replaceChatAuth,
  saveDegraded,
  withChatLock,
} from "./storage.ts";
import {
  getBrowserFingerprint,
  requestTurnstileToken,
  subscribeTurnstileCancellation,
  type TurnstileHooks,
} from "./widgets.ts";

export type AllowanceResponse = {
  readonly allowanceExpiresAt: number;
  readonly allowanceToken: string;
  readonly maxQuestionChars?: number | undefined;
  readonly block: ChatBlock | null;
  readonly browserToken: string;
  readonly degraded: ChatDegraded;
  readonly tier: ChatTier;
  readonly user: ChatUser | null;
};

export type ChatAccess = Omit<AllowanceResponse, "degraded"> & {
  readonly degraded: ChatDegraded | null;
};

/**
The server's last refusal to check this browser and the moment asking again can succeed. Until then
another attempt would only run Turnstile to be refused again.
*/
type RateLimit = { data: unknown; until: number };

type AllowanceScope = {
  readonly apiOrigin?: string;
  readonly rateLimit: RateLimit;
  readonly state: {
    cachedAccess: ChatAccess | null;
    pending: null | PendingAllowance;
  };
};

const defaultScope: AllowanceScope = {
  rateLimit: { data: {}, until: 0 },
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
    rateLimit: { data: {}, until: 0 },
    state: { cachedAccess: null, pending: null },
  };
  alternateScopes.set(apiOrigin, scope);
  return scope;
};

/** The server's own explanation of the refusal, with the time still to wait. */
const describeRateLimit = (rateLimit: RateLimit, retryAfterSec: number): string =>
  describeApiFailure({ data: rateLimit.data, retryAfterSec, status: 429 });

/** Throws while the server's last refusal still stands, naming the time left to wait. */
const assertRateLimitOver = (rateLimit: RateLimit): void => {
  const seconds = Math.ceil((rateLimit.until - Date.now()) / 1000);
  if (seconds > 0) {
    throw new Error(describeRateLimit(rateLimit, seconds));
  }
};

/** A failed check is reported in the server's words; a rate limit is remembered until it is over. */
const failAllowance = (rateLimit: RateLimit, res: ApiResult): never => {
  if (res.status === 429 && res.retryAfterSec !== null) {
    Object.assign(rateLimit, { data: res.data, until: Date.now() + res.retryAfterSec * 1000 });
    throw new Error(describeRateLimit(rateLimit, res.retryAfterSec));
  }
  throw new Error(describeApiFailure(res));
};

const readCachedAccess = (scope: AllowanceScope): ChatAccess | null => {
  if (scope.apiOrigin !== undefined) {
    const cached = scope.state.cachedAccess;
    return cached !== null && cached.allowanceExpiresAt > Date.now() + 60_000 ? cached : null;
  }
  const cached = readStoredAuth();
  if (
    cached.allowanceToken === null ||
    cached.browserToken === null ||
    cached.allowanceExpiresAt <= Date.now() + 60_000
  ) {
    return null;
  }
  return {
    allowanceExpiresAt: cached.allowanceExpiresAt,
    allowanceToken: cached.allowanceToken,
    maxQuestionChars: cached.maxQuestionChars,
    block: null,
    browserToken: cached.browserToken,
    degraded: null,
    tier: cached.tier,
    user: cached.user,
  };
};

type AccessContext = {
  readonly scope: AllowanceScope;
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
  const verification = Promise.all([
    requestTurnstileToken(getChatEnvConfig().turnstileSiteKey, context.hooks, context.signal),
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

const rememberAllowance = async (
  context: AccessContext,
  data: AllowanceResponse,
): Promise<ChatAccess> => {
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
  saveDegraded(data.degraded);
  return { ...data, maxQuestionChars };
};

const refreshAllowance = async (context: AccessContext): Promise<ChatAccess> =>
  await withChatLock(
    context.scope.apiOrigin === undefined
      ? "browser-token-init"
      : `browser-token-init:${context.scope.apiOrigin}`,
    async () => {
      context.signal.throwIfAborted();
      assertAccessSession(context);
      const cached = readCachedAccess(context.scope);
      if (cached !== null) {
        return cached;
      }
      assertRateLimitOver(context.scope.rateLimit);
      const res = await postAllowance(context);
      if (!res.ok) {
        failAllowance(context.scope.rateLimit, res);
      }
      return await rememberAllowance(context, parseAllowanceResponse(res.data));
    },
    context.signal,
  );

type PendingAllowance = {
  readonly controller: AbortController;
  readonly promise: Promise<ChatAccess>;
  readonly sessionToken: null | string;
  readonly consumers: Set<symbol>;
};

const startAllowance = (
  scope: AllowanceScope,
  hooks: TurnstileHooks,
  sessionToken: null | string,
): PendingAllowance => {
  const controller = new AbortController();
  const timer = globalThis.setTimeout(() => {
    controller.abort(new Error("Browser verification timed out"));
  }, 120_000);
  const unsubscribe = subscribeTurnstileCancellation(() => {
    controller.abort(new Error("Turnstile cancelled"));
  });
  const promise = finishAllowance({ scope, hooks, sessionToken, signal: controller.signal }, () => {
    globalThis.clearTimeout(timer);
    unsubscribe();
  });
  return { controller, promise, sessionToken, consumers: new Set() };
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

const acquireAllowance = (scope: AllowanceScope, hooks: TurnstileHooks): PendingAllowance => {
  const sessionToken = scope.apiOrigin === undefined ? readStoredAuth().sessionToken : null;
  const { state } = scope;
  const pending = state.pending;
  const shared =
    pending !== null && pending.sessionToken === sessionToken && !pending.controller.signal.aborted
      ? pending
      : startAllowance(scope, hooks, sessionToken);
  state.pending = shared;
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
  } = {},
): Promise<ChatAccess> => {
  options.signal?.throwIfAborted();
  const scope = allowanceScope(options.apiOrigin);
  const cached = readCachedAccess(scope);
  if (cached !== null) {
    return cached;
  }
  options.onChecking?.();
  const shared = acquireAllowance(scope, hooks);
  const consumer = Symbol();
  shared.consumers.add(consumer);
  try {
    return await awaitWithSignal(shared.promise, options.signal ?? shared.controller.signal);
  } finally {
    shared.consumers.delete(consumer);
    releaseAllowance(scope, shared);
  }
};
