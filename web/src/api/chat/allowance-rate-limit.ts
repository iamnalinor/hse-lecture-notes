import { type ApiResult, describeApiFailure } from "./http.ts";
import { TurnstileError } from "./turnstile.ts";

export const describeAllowanceError = (error: unknown): string => {
  if (error instanceof TurnstileError) {
    const code = error.code === null ? "" : ` (код Cloudflare ${error.code})`;
    return `Не удалось проверить браузер${code}. Повтори через минуту; если не поможет, отключи блокировщик рекламы или смени сеть (VPN, мобильный интернет).`;
  }
  const detail = error instanceof Error ? error.message : String(error);
  return `Ошибка доступа к чату: ${detail}`;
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
