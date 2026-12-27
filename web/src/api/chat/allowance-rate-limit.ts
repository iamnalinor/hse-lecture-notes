import type { ChatTier, ChatUser } from "#web/domain/chat/model.ts";

import { failureDetail } from "#web/domain/failure.ts";

import { type ApiResult, describeApiFailure } from "./http.ts";
import { readAllowanceRetry, readStoredAuth, saveAllowanceRetry } from "./storage.ts";
import { TurnstileError } from "./turnstile.ts";

export type ChatAccess = {
  readonly allowanceExpiresAt: number;
  readonly allowanceToken: string;
  readonly maxQuestionChars?: number | undefined;
  readonly browserToken: string;
  readonly tier: ChatTier;
  readonly user: ChatUser | null;
};

export const readCachedAccess = (): ChatAccess | null => {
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
    browserToken: cached.browserToken,
    tier: cached.tier,
    user: cached.user,
  };
};

export const describeAllowanceError = (error: unknown): string => {
  if (error instanceof TurnstileError) {
    const code = error.code === null ? "" : ` (код Cloudflare ${error.code})`;
    return `Не удалось проверить браузер${code}. Повтори через минуту; если не поможет, отключи блокировщик рекламы или смени сеть (VPN, мобильный интернет).`;
  }
  return `Не получилось проверить доступ к чату (${failureDetail(error)})`;
};

export class BrowserVerificationError extends Error {
  override readonly name = "BrowserVerificationError";

  constructor(cause: unknown) {
    super(describeAllowanceError(cause), { cause });
  }
}

/** Keeps the response status available to consumers without parsing the chat message. */
export class AllowanceHttpError extends Error {
  readonly status: number;
  readonly retryAfterSec: null | number;

  constructor(response: Pick<ApiResult, "data" | "retryAfterSec" | "status">) {
    super(describeApiFailure(response));
    this.status = response.status;
    this.retryAfterSec = response.retryAfterSec;
  }
}

export type AllowanceRateLimit = {
  readonly assertOver: () => void;
  readonly fail: (response: ApiResult) => never;
};

export const PROACTIVE_REFRESH_MARGIN_MS = 120_000;

export type PendingAllowanceBase = {
  readonly controller: AbortController;
  readonly sessionToken: null | string;
  readonly refreshFor: string | undefined;
  readonly isProactive: boolean;
};

export const canReusePendingAllowance = <T extends PendingAllowanceBase>(
  pending: null | T,
  {
    isProactive,
    refreshFor,
    sessionToken,
  }: {
    readonly isProactive: boolean;
    readonly refreshFor: string | undefined;
    readonly sessionToken: null | string;
  },
): pending is T =>
  pending !== null &&
  pending.sessionToken === sessionToken &&
  !pending.controller.signal.aborted &&
  (!pending.isProactive || isProactive) &&
  (refreshFor === undefined || pending.refreshFor === refreshFor);

export const shouldRefreshAllowanceInBackground = (
  allowanceExpiresAt: number,
  hasPending: boolean,
): boolean =>
  !hasPending &&
  allowanceExpiresAt - Date.now() < PROACTIVE_REFRESH_MARGIN_MS &&
  typeof globalThis.document === "object" &&
  globalThis.document.visibilityState === "visible";

export const runBackgroundAllowance = async (
  task: Promise<unknown>,
  onFinally: () => void,
): Promise<void> => {
  try {
    await task;
  } catch {
    // Proactive refresh is best-effort; foreground calls handle retries/errors.
  } finally {
    onFinally();
  }
};

export const maybeScheduleBackgroundAllowance = (params: {
  readonly allowanceExpiresAt: number;
  readonly hasPending: boolean;
  readonly start: () => {
    readonly consumers: Set<symbol>;
    readonly promise: Promise<unknown>;
    readonly release: () => void;
  };
}): void => {
  if (!shouldRefreshAllowanceInBackground(params.allowanceExpiresAt, params.hasPending)) {
    return;
  }
  const shared = params.start();
  const consumer = Symbol();
  shared.consumers.add(consumer);
  void runBackgroundAllowance(shared.promise, () => {
    shared.consumers.delete(consumer);
    shared.release();
  });
};

export const createDefaultRateLimit = (): AllowanceRateLimit => ({
  assertOver: () => {
    const now = Date.now();
    const retry = readAllowanceRetry(now);
    if (retry === undefined) {
      return;
    }
    throw new AllowanceHttpError({
      data: retry.data,
      retryAfterSec: Math.ceil((retry.until - now) / 1000),
      status: 429,
    });
  },
  fail: (res) => {
    if (res.status === 429 && res.retryAfterSec !== null) {
      saveAllowanceRetry(Date.now() + res.retryAfterSec * 1000, res.data);
    }
    throw new AllowanceHttpError(res);
  },
});

export const createOriginRateLimit = (): AllowanceRateLimit => {
  const retry: { data: unknown; until: number } = { data: {}, until: 0 };
  return {
    assertOver: () => {
      const retryAfterSec = Math.ceil((retry.until - Date.now()) / 1000);
      if (retryAfterSec > 0) {
        throw new AllowanceHttpError({
          data: retry.data,
          retryAfterSec,
          status: 429,
        });
      }
    },
    fail: (response) => {
      if (response.status === 429 && response.retryAfterSec !== null) {
        Object.assign(retry, {
          data: response.data,
          until: Date.now() + response.retryAfterSec * 1000,
        });
      }
      throw new AllowanceHttpError(response);
    },
  };
};
