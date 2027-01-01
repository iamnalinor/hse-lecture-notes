import type {
  ChatMessageStatus,
  ChatThread,
  ChatThreadSummary,
  ChatTier,
  ChatUser,
} from "#web/domain/chat/model.ts";

import { TelegramCodeSubmitError, TelegramLoginCancelled, TelegramLoginError } from "./abort.ts";
import { BrowserVerificationError, ensureBrowserAllowance } from "./access.ts";
import {
  apiJson,
  type ApiResult,
  describeApiFailure,
  getChatEnvConfig,
  isExpiredSession,
} from "./http.ts";
import {
  runStatusResponse,
  TelegramCodeAvailabilitySchema,
  TelegramSessionSchema,
  threadResponse,
} from "./response-schemas.ts";
import { loginKey } from "./session-key.ts";
import {
  assertSameSession,
  expireSession,
  readLoginKey,
  readStoredAuth,
  replaceChatAuth,
  storeRenewal,
  withChatLock,
} from "./storage.ts";
import { loadTelegramSdk, openTelegramLoginPopup, type TurnstileHooks } from "./widgets.ts";

export { type ChatAccess, ensureChatAllowance } from "./account.ts";
export { getChatEnvConfig, isChatConfigured } from "./http.ts";

export type ThreadResponse = {
  readonly hasMore?: boolean;
  readonly requestedThreadMissing: boolean;
  readonly thread: ChatThread | null;
  readonly threads: readonly ChatThreadSummary[];
};

export type RunStatusResponse = {
  readonly assistantMessageId: string;
  readonly expiresAt: number;
  readonly runId: string;
  readonly status: ChatMessageStatus;
  readonly threadId: string;
};

type HistoryCursor = Pick<ChatThreadSummary, "id" | "updatedAt">;
const threadUrl = (id?: null | string, before?: HistoryCursor, beforeSeq?: number): string => {
  const query = new URLSearchParams();
  if (id !== undefined && id !== null) {
    query.set("threadId", id);
  }
  if (before !== undefined) {
    query.set("beforeUpdatedAt", String(before.updatedAt));
    query.set("beforeId", before.id);
  }
  if (beforeSeq !== undefined) {
    query.set("beforeSeq", String(beforeSeq));
  }
  return `/v1/thread?${query}`;
};

type StoredAuth = ReturnType<typeof readStoredAuth>;
const hasSameOwner = (a: StoredAuth, b: StoredAuth): boolean =>
  a.browserToken === b.browserToken && a.user?.id === b.user?.id;

const readHistoryPage = async (
  url: string,
  auth: StoredAuth,
  canRetry: boolean,
): Promise<null | ThreadResponse> => {
  const res = await apiJson(url, { method: "GET" }, { auth });
  const { sessionToken } = auth;
  const isExpired = sessionToken !== null && isExpiredSession(res);
  if (isExpired && (await expireSession(sessionToken)) === "expired") {
    throw new Error(describeApiFailure(res));
  }
  const current = readStoredAuth();
  if (!hasSameOwner(auth, current)) {
    return null;
  }
  if (isExpired || loginKey(current.sessionToken) !== loginKey(sessionToken)) {
    return canRetry ? await readHistoryPage(url, current, false) : null;
  }
  if (!res.ok) {
    throw new Error(describeApiFailure(res));
  }
  const { renewedSessionToken, ...page } = threadResponse.parse(res.data);
  await storeRenewal(auth, renewedSessionToken);
  return hasSameOwner(auth, readStoredAuth()) ? page : null;
};

/** `null`: there is no account to read for, or another one signed in meanwhile. A failed read throws. */
export const fetchChatThread = async (
  threadId?: null | string,
  before?: HistoryCursor,
  beforeSeq?: number,
): Promise<null | ThreadResponse> => {
  const auth = readStoredAuth();
  return auth.browserToken === null && auth.sessionToken === null
    ? null
    : await readHistoryPage(threadUrl(threadId, before, beforeSeq), auth, true);
};

export const fetchChatRunStatus = async (
  runId: string,
): Promise<"refresh-history" | null | RunStatusResponse> => {
  const res = await apiJson(`/v1/runs/${encodeURIComponent(runId)}/status`, { method: "GET" });
  if ([401, 403, 404].includes(res.status)) {
    // History can reconcile expired authentication or a run that no longer exists.
    return "refresh-history";
  }
  const parsed = res.ok ? runStatusResponse.safeParse(res.data).data : undefined;
  return parsed?.runId === runId ? parsed : null;
};

const verifyBrowserForLogin = async (hooks: TurnstileHooks, signal: AbortSignal): Promise<void> => {
  try {
    await ensureBrowserAllowance(hooks, { signal });
  } catch (error) {
    throw new BrowserVerificationError(error);
  }
};

const getLoginToken = async (
  hooks: TurnstileHooks,
  requiresBrowser: boolean,
  didWaitForSdk: boolean,
): Promise<string> => {
  const controller = new AbortController();
  try {
    const [idToken] = await Promise.all([
      openTelegramLoginPopup(getChatEnvConfig().telegramClientId, {
        didWaitForSdk,
        signal: controller.signal,
      }),
      requiresBrowser && verifyBrowserForLogin(hooks, controller.signal),
    ]);
    return idToken;
  } finally {
    controller.abort();
  }
};

const responseErrorCode = (data: unknown): string | undefined => {
  if (typeof data !== "object" || data === null || !("code" in data)) {
    return undefined;
  }
  return typeof data.code === "string" ? data.code : undefined;
};

const toCodeSubmitError = (res: ApiResult): TelegramCodeSubmitError => {
  const code = responseErrorCode(res.data);
  if (code === "invalid_login_code" && res.status === 401) {
    return new TelegramCodeSubmitError("invalid", describeApiFailure(res));
  }
  if (code === "login_code_rate_limited" && res.status === 429) {
    return new TelegramCodeSubmitError("rate_limited", describeApiFailure(res), res.retryAfterSec);
  }
  return new TelegramCodeSubmitError("network", describeApiFailure(res), res.retryAfterSec);
};

const completeTelegramAuth = async (
  expectedLogin: null | string,
  request: {
    readonly path: "/v1/auth/telegram" | "/v1/auth/telegram-code";
    readonly payload: Record<string, unknown>;
    readonly signal?: AbortSignal;
    readonly onFailure: (res: ApiResult) => Error;
  },
): Promise<{ readonly user: ChatUser; readonly tier: ChatTier }> =>
  await withChatLock(
    "telegram-login",
    async () => {
      const auth = assertSameSession(expectedLogin);
      const res = await apiJson(
        request.path,
        {
          body: JSON.stringify(request.payload),
          headers: { "Content-Type": "application/json" },
          method: "POST",
          ...(request.signal !== undefined && { signal: request.signal }),
        },
        { auth, shouldSendSession: false },
      );
      if (!res.ok) {
        throw request.onFailure(res);
      }
      const session = TelegramSessionSchema.parse(res.data);
      // The verified browser owns the allowance. The session supplies the new account and tier.
      await replaceChatAuth(expectedLogin, (current) => {
        // The dialog may have been closed while this waited for another tab's lock.
        request.signal?.throwIfAborted();
        return current.browserToken === session.browserToken &&
          current.allowanceToken !== null &&
          current.allowanceExpiresAt > Date.now()
          ? { ...current, ...session }
          : { ...session, allowanceToken: null, allowanceExpiresAt: 0 };
      });
      return session;
    },
    request.signal,
  );

export const fetchTelegramCodeBot = async (signal?: AbortSignal): Promise<string> => {
  const res = await apiJson(
    "/v1/auth/telegram-code",
    { method: "GET", ...(signal !== undefined && { signal }) },
    { shouldSendSession: false },
  );
  if (!res.ok) {
    throw new Error(describeApiFailure(res));
  }
  return TelegramCodeAvailabilitySchema.parse(res.data).botUsername;
};

export const loginViaTelegramCode = async (
  code: string,
  expectedLogin: null | string,
  signal?: AbortSignal,
): Promise<{ readonly user: ChatUser; readonly tier: ChatTier }> =>
  await completeTelegramAuth(expectedLogin, {
    path: "/v1/auth/telegram-code",
    payload: { code },
    ...(signal !== undefined && { signal }),
    onFailure: toCodeSubmitError,
  });

export const loginViaTelegram = async (
  turnstileHooks: TurnstileHooks,
  waitSignal?: AbortSignal,
): Promise<{ readonly user: ChatUser; readonly tier: ChatTier }> => {
  const { browserToken, sessionToken } = readStoredAuth();
  const expectedLogin = loginKey(sessionToken);
  const pending = loadTelegramSdk(waitSignal);
  if (pending !== null) {
    await pending;
    if (waitSignal?.aborted === true || readLoginKey() !== expectedLogin) {
      throw new TelegramLoginCancelled("wait");
    }
    // The browser may have withdrawn permission to open a popup while the script loaded.
    const activation = globalThis.navigator.userActivation as undefined | UserActivation;
    if (activation?.isActive !== true) {
      throw new TelegramLoginError("activation_expired");
    }
  }
  // From here on the login belongs to the popup and can outlive the chat panel.
  const idToken = await getLoginToken(turnstileHooks, browserToken === null, pending !== null);
  return await completeTelegramAuth(expectedLogin, {
    path: "/v1/auth/telegram",
    payload: { telegramIdToken: idToken },
    onFailure: (res) => new Error(describeApiFailure(res)),
  });
};
