import type { Env } from "../types";

import { consumeRateLimit, type RateLimitVerdict } from "./limiter";
import { networkKey } from "./network-key";

/** The two things a relay connection is counted by: the browser that passed Turnstile and its network. */
export type WsLimitSubject = {
  /** `browserId` of the verified captcha allowance. */
  readonly browserId: string;
  /** `clientIp(request)`: the edge's `CF-Connecting-IP`, the only address a limit may use. */
  readonly ip: null | string | undefined;
};

export type WsLimitVerdict = RateLimitVerdict & {
  /** Which counter is exhausted; names the limit in the refusal. */
  readonly scope?: "browser" | "network";
};

/**
Two-level limit of the eJudge relay; its route calls this before creating a `WebSocketPair`. The
browser counter goes first: it is the precise one, so one misbehaving browser is refused before it
spends the budget of everyone behind the same NAT, and its refusals leave that budget untouched.
The network is the address of this request, never one stored in the allowance: a phone changes
addresses while its allowance is still valid.
*/
export async function checkWsLimits(
  env: Pick<Env, "RELAY_RATE_LIMIT_PER_BROWSER" | "RELAY_RATE_LIMIT_PER_NETWORK">,
  subject: WsLimitSubject,
): Promise<WsLimitVerdict> {
  const browser = await consumeRateLimit(env.RELAY_RATE_LIMIT_PER_BROWSER, subject.browserId);
  if (!browser.allowed) {
    return { ...browser, scope: "browser" };
  }
  const network = await consumeRateLimit(env.RELAY_RATE_LIMIT_PER_NETWORK, networkKey(subject.ip));
  return network.allowed ? network : { ...network, scope: "network" };
}
