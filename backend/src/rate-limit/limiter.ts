/**
Thin wrapper over the Workers rate limit binding (`ratelimits` in `wrangler.jsonc`). The limits
themselves live there, next to the reason for each number; the code only names the counter.
Counters are kept by Cloudflare, so no table is involved.
*/

/** Every limiter counts in windows of one minute: the longest period the binding offers. */
export const RATE_LIMIT_PERIOD_SEC = 60;

export type RateLimitVerdict =
  | { readonly allowed: false; readonly retryAfterSec: number }
  | { readonly allowed: true };

/**
Takes one unit from the counter of `key`. A missing binding is an error, never a free pass: it is
declared next to the code that reads it, so its absence is a deployment mistake that must be loud.
The binding cannot say when its window ends, so a refused request waits a whole period.
*/
export async function consumeRateLimit(
  binding: null | RateLimit | undefined,
  key: string,
): Promise<RateLimitVerdict> {
  if (binding === null || binding === undefined) {
    throw new Error("Rate limit binding is not configured");
  }
  const { success } = await binding.limit({ key });
  return success ? { allowed: true } : { allowed: false, retryAfterSec: RATE_LIMIT_PERIOD_SEC };
}

/** What a refused request carries besides its status, in the headers Cloudflare and browsers read. */
export function rateLimitHeaders(retryAfterSec: number): Headers {
  return new Headers({ "Retry-After": String(retryAfterSec) });
}
