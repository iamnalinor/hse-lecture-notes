/**
In-memory double of the Workers rate limit binding (`ratelimits` in `wrangler.jsonc`). It stands in
for Cloudflare's infrastructure, not for logic under test: `limitPerPeriod` successes per key.
*/
export type FakeRateLimit = {
  readonly limitPerPeriod: number;
  /** How many units the key has taken so far. */
  taken(key: string): number;
} & RateLimit;

export const fakeRateLimit = (limitPerPeriod: number): FakeRateLimit => {
  const used = new Map<string, number>();
  return {
    limitPerPeriod,
    // eslint-disable-next-line @typescript-eslint/promise-function-async -- a synchronous fake: it returns an already settled promise
    limit: ({ key }) => {
      const count = (used.get(key) ?? 0) + 1;
      used.set(key, count);
      return Promise.resolve({ success: count <= limitPerPeriod });
    },
    taken: (key) => used.get(key) ?? 0,
  };
};

/** The numbers declared in `wrangler.jsonc`; `tests/rate-limit.test.ts` checks the two agree. */
export const FAKE_LIMITS = { RL_ALLOWANCE_NET: 30, RL_WS_BROWSER: 60, RL_WS_NET: 600 } as const;

type RateLimitEnv = Record<keyof typeof FAKE_LIMITS, RateLimit>;

/** The three bindings of `wrangler.jsonc`, typed exactly as `Env` has them. */
export const fakeRateLimits = (): RateLimitEnv => ({
  RL_ALLOWANCE_NET: fakeRateLimit(FAKE_LIMITS.RL_ALLOWANCE_NET),
  RL_WS_BROWSER: fakeRateLimit(FAKE_LIMITS.RL_WS_BROWSER),
  RL_WS_NET: fakeRateLimit(FAKE_LIMITS.RL_WS_NET),
});
