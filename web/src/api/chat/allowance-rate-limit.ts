import { type ApiResult, describeApiFailure } from "./http.ts";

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
        throw new Error(describeApiFailure({ data: retry.data, retryAfterSec, status: 429 }));
      }
    },
    fail: (response) => {
      if (response.status === 429 && response.retryAfterSec !== null) {
        Object.assign(retry, {
          data: response.data,
          until: Date.now() + response.retryAfterSec * 1000,
        });
      }
      throw new Error(describeApiFailure(response));
    },
  };
};
