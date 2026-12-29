import type { TrackedD1 } from "../db";
import type { Env, Tier } from "../types";
import type { AllowanceResult } from "./route";

import {
  policyQuestionLimit,
  resolveBrowserToken,
  sessionRenewal,
  type VerifiedSession,
  verifyActiveSession,
} from "../auth/session";
import { loadAccountTier } from "../auth/tiers";
import { clientIp } from "../http/ip-address";
import {
  BROWSER_TOKEN_MESSAGE,
  RATE_LIMITED_MESSAGE,
  SESSION_EXPIRED_MESSAGE,
} from "../http/public-error";
import { loadPolicy } from "../quotas/policy";
import { consumeRateLimit, rateLimitHeaders } from "../rate-limit/limiter";
import { networkKey } from "../rate-limit/network-key";
import { verifyCaptchaAllowance } from "./captcha";

export async function accountHints(
  db: TrackedD1,
  session: null | VerifiedSession,
  env?: Pick<Env, "ALLOWANCE_JWT_SECRET">,
): Promise<{
  tier: Tier;
  maxQuestionChars: number;
  user: null | { id: number; name: string };
  renewedSessionToken?: string;
}> {
  const tier = session === null ? "guest" : await loadAccountTier(db, session.telegramId);
  const user = session === null ? null : { id: session.telegramId, name: session.telegramName };
  const policy = await loadPolicy(db);
  return {
    user,
    tier,
    maxQuestionChars: policyQuestionLimit(policy.maxQuestionChars),
    ...(env !== undefined && (await sessionRenewal(env, session, policy.sessionTtlMs))),
  };
}

/** Chat display hints only. Message admission always checks the current policy and identity. */
export async function handleAccount(
  env: Pick<
    Env,
    "ALLOWANCE_JWT_SECRET" | "ALLOWANCE_RATE_LIMIT_PER_NETWORK" | "BROWSER_TOKEN_SECRET"
  >,
  database: () => TrackedD1,
  { request, sessionToken }: { request: Request; sessionToken: null | string },
): Promise<AllowanceResult> {
  const limit = await consumeRateLimit(
    env.ALLOWANCE_RATE_LIMIT_PER_NETWORK,
    `account:${networkKey(clientIp(request))}`,
  );
  if (!limit.allowed) {
    const { retryAfterSec } = limit;
    return {
      status: 429,
      body: { code: "rate_limited", message: RATE_LIMITED_MESSAGE, retryAfterSec },
      headers: rateLimitHeaders(retryAfterSec),
    };
  }
  const browser = await resolveBrowserToken(
    env.BROWSER_TOKEN_SECRET,
    request.headers.get("X-Browser-Token"),
  );
  if (browser.status !== "ok") {
    return {
      status: 401,
      body: { code: "browser_token_required", message: BROWSER_TOKEN_MESSAGE },
    };
  }
  const allowance = await verifyCaptchaAllowance(env, request.headers.get("X-Allowance-Token"));
  if (allowance?.browserId !== browser.browserId) {
    return {
      status: 401,
      body: { code: "allowance_expired", message: "Пропуск в чат истек. Попробуй еще раз." },
    };
  }
  const session = await verifyActiveSession(env, sessionToken, browser.browserId);
  return sessionToken !== null && session === null
    ? { status: 401, body: { code: "session_expired", message: SESSION_EXPIRED_MESSAGE } }
    : { status: 200, body: await accountHints(database(), session, env) };
}
