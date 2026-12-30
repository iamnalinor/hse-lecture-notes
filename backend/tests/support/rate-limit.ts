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

/** The numbers declared in `wrangler.jsonc`; `tests/rate-limit/limiter.test.ts` checks the two agree. */
export const FAKE_LIMITS = {
  ALLOWANCE_RATE_LIMIT_PER_NETWORK: 15,
  GRADES_RATE_LIMIT_PER_NETWORK: 10,
  RELAY_RATE_LIMIT_PER_BROWSER: 30,
  RELAY_RATE_LIMIT_PER_NETWORK: 60,
  TELEGRAM_WEBHOOK_INSTALL_RATE_LIMIT: 6,
} as const;

type RateLimitEnv = Record<keyof typeof FAKE_LIMITS, RateLimit>;

/** The bindings of `wrangler.jsonc`, typed exactly as `Env` has them. */
export const fakeRateLimits = (): RateLimitEnv => ({
  ALLOWANCE_RATE_LIMIT_PER_NETWORK: fakeRateLimit(FAKE_LIMITS.ALLOWANCE_RATE_LIMIT_PER_NETWORK),
  GRADES_RATE_LIMIT_PER_NETWORK: fakeRateLimit(FAKE_LIMITS.GRADES_RATE_LIMIT_PER_NETWORK),
  RELAY_RATE_LIMIT_PER_BROWSER: fakeRateLimit(FAKE_LIMITS.RELAY_RATE_LIMIT_PER_BROWSER),
  RELAY_RATE_LIMIT_PER_NETWORK: fakeRateLimit(FAKE_LIMITS.RELAY_RATE_LIMIT_PER_NETWORK),
  TELEGRAM_WEBHOOK_INSTALL_RATE_LIMIT: fakeRateLimit(
    FAKE_LIMITS.TELEGRAM_WEBHOOK_INSTALL_RATE_LIMIT,
  ),
});
