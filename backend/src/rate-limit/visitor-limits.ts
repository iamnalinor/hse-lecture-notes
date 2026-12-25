import { consumeRateLimit, type RateLimitVerdict } from "./limiter";
import { networkKey } from "./network-key";

/** The two things a request is counted by: the browser that passed Turnstile and its network. */
export type VisitorSubject = {
  /** `browserId` of the verified captcha allowance. */
  readonly browserId: string;
  /** `clientIp(request)`: the edge's `CF-Connecting-IP`, the only address a limit may use. */
  readonly ip: null | string | undefined;
};

export type VisitorVerdict = RateLimitVerdict & {
  /** Which counter is exhausted; names the limit in the refusal. */
  readonly scope?: "browser" | "network";
};

/** The bindings of one route: every route has its own pair, so that one does not spend the budget of another. */
type VisitorLimits = {
  readonly perBrowser: RateLimit;
  readonly perNetwork: RateLimit;
};

/**
Two-level limit of a route behind the captcha allowance: the eJudge relay calls it before creating a
`WebSocketPair`, the grades before reading the database. The browser counter goes first: it is the
precise one, so one misbehaving browser is refused before it spends the budget of everyone behind the
same NAT, and its refusals leave that budget untouched. The network is the address of this request,
never one stored in the allowance: a phone changes addresses while its allowance is still valid.
*/
export async function checkVisitorLimits(
  { perBrowser, perNetwork }: VisitorLimits,
  subject: VisitorSubject,
): Promise<VisitorVerdict> {
  const browser = await consumeRateLimit(perBrowser, subject.browserId);
  if (!browser.allowed) {
    return { ...browser, scope: "browser" };
  }
  const network = await consumeRateLimit(perNetwork, networkKey(subject.ip));
  return network.allowed ? network : { ...network, scope: "network" };
}
