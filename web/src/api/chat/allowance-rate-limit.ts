import { type ApiResult, describeApiFailure } from "./http.ts";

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

export const createOriginRateLimit = (): AllowanceRateLimit => {
  const retry: { data: unknown; until: number } = { data: {}, until: 0 };
  return {
    assertOver: () => {
      const retryAfterSec = Math.ceil((retry.until - Date.now()) / 1000);
      if (retryAfterSec > 0) {
        throw new AllowanceHttpError({ data: retry.data, retryAfterSec, status: 429 });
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
