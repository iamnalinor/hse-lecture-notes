import type { TrackedD1 } from "../db";
import type { CaptchaAllowanceJwtPayload, Env, Tier } from "../types";

import {
  policyQuestionLimit,
  resolveBrowserToken,
  type TurnstileVerifyResult,
  verifyActiveSession,
  verifyTurnstileToken,
} from "../auth/session";
import { loadAccountTier } from "../auth/tiers";
import { mintBrowserToken, signHs256Jwt } from "../crypto";
import { clientIp } from "../http/ip-address";
import { RATE_LIMITED_MESSAGE } from "../http/public-error";
import { loadPolicy } from "../quotas/policy";
import { consumeRateLimit, rateLimitHeaders } from "../rate-limit/limiter";
import { networkKey } from "../rate-limit/network-key";
import { allowanceCookie } from "./cookie";

const ALLOWANCE_TTL_MS = 30 * 60_000;

export type AllowanceRequestBody = {
  turnstileToken?: string;
  sessionToken?: string;
  browserToken?: string;
  fingerprint?: string;
};

export type AllowanceOptions = {
  nowMs?: number;
  turnstileVerifier?: (token: string, ip: string) => Promise<TurnstileVerifyResult>;
};

/** One call of the route: what the request carried, and what the handler needs to answer it. */
export type AllowanceCall = {
  readonly body: AllowanceRequestBody;
  readonly db: TrackedD1;
  readonly env: Env;
  readonly request: Request;
};

export type AllowanceResult = {
  readonly status: number;
  readonly body: Record<string, unknown>;
  /** `Set-Cookie` with the allowance for the relay; `Retry-After` when the limit refuses. */
  readonly headers?: Headers;
};

function rateLimited(retryAfterSec: number): AllowanceResult {
  return {
    status: 429,
    body: { code: "rate_limited", message: RATE_LIMITED_MESSAGE, retryAfterSec },
    headers: rateLimitHeaders(retryAfterSec),
  };
}

function fingerprintOf(body: AllowanceRequestBody): string {
  return typeof body.fingerprint === "string" ? body.fingerprint.trim().slice(0, 128) : "";
}

type HumanBrowser = { readonly browserId: string; readonly browserToken: string };

/**
Turnstile is always required, both for a fresh allowance and for a new browser token. The address
sent to Cloudflare is the edge's own; nothing the client claims about it is used.
*/
async function verifyHumanBrowser(context: {
  readonly body: AllowanceRequestBody;
  readonly env: Env;
  readonly options: AllowanceOptions;
  readonly request: Request;
  readonly visitorIp: null | string;
}): Promise<AllowanceResult | HumanBrowser> {
  const { body, env, options, request, visitorIp } = context;
  const storageToken = body.browserToken ?? request.headers.get("X-Browser-Token");
  const browser = await resolveBrowserToken(env.BROWSER_TOKEN_SECRET, storageToken);
  const verifier =
    options.turnstileVerifier ??
    (async (token: string, ip: string) => await verifyTurnstileToken(env, token, ip));
  const turnstile = await verifier(body.turnstileToken ?? "", visitorIp ?? "");
  if (!turnstile.ok) {
    return {
      status: 403,
      body: {
        code: "turnstile_failed",
        message: "Проверка, что ты не робот, не прошла. Попробуй еще раз.",
        reason: turnstile.reason,
      },
    };
  }
  if (browser.status === "ok") {
    return { browserId: browser.browserId, browserToken: browser.browserToken };
  }
  return await mintBrowserToken(env.BROWSER_TOKEN_SECRET);
}

type Account = {
  readonly tier: Tier;
  readonly user: null | { readonly id: number; readonly name: string };
};

/**
The account of this response, read from the session now. The allowance itself names no account,
so one token serves a guest and a signed-in browser of the same site.
*/
async function sessionAccount(request: {
  readonly body: AllowanceRequestBody;
  readonly browserId: string;
  readonly db: TrackedD1;
  readonly env: Env;
  readonly nowMs: number;
}): Promise<Account> {
  const { body, browserId, db, env, nowMs } = request;
  const session = await verifyActiveSession(env, body.sessionToken, browserId, nowMs);
  if (session === null) {
    return { tier: "guest", user: null };
  }
  return {
    tier: await loadAccountTier(db, session.telegramId),
    user: { id: session.telegramId, name: session.telegramName },
  };
}

/** Signs the allowance and reports when it expires, which is also when the cookie expires. */
async function signCaptchaAllowance(
  env: Pick<Env, "ALLOWANCE_JWT_SECRET">,
  issue: {
    readonly browserId: string;
    readonly fingerprint: string;
    readonly nowMs: number;
    readonly ttlMs: number;
  },
): Promise<{ allowanceExpMs: number; allowanceToken: string }> {
  const allowanceExpMs = issue.nowMs + issue.ttlMs;
  const allowanceToken = await signHs256Jwt(env.ALLOWANCE_JWT_SECRET, {
    typ: "captcha_allowance",
    browserId: issue.browserId,
    ...(issue.fingerprint !== "" && { fingerprint: issue.fingerprint }),
    iat: Math.floor(issue.nowMs / 1000),
    exp: Math.floor(allowanceExpMs / 1000),
  } satisfies CaptchaAllowanceJwtPayload);
  return { allowanceExpMs, allowanceToken };
}

type IssuedAllowance = {
  readonly account: Account;
  readonly allowanceExpMs: number;
  readonly allowanceToken: string;
  readonly browserToken: string;
  readonly maxQuestionChars: number;
  readonly ttlMs: number;
};

function issuedResponse(issued: IssuedAllowance, request: Request): AllowanceResult {
  const { account, allowanceToken, browserToken, maxQuestionChars, ttlMs } = issued;
  return {
    status: 200,
    body: {
      browserToken,
      allowanceToken,
      allowanceExpiresAt: issued.allowanceExpMs,
      maxQuestionChars,
      tier: account.tier,
      user: account.user,
    },
    headers: new Headers({
      "Set-Cookie": allowanceCookie(allowanceToken, Math.floor(ttlMs / 1000), request),
    }),
  };
}

/**
Issues a fresh allowance after Turnstile. The token proves only that this browser is human; the
account, tier and limit in the response describe this request, not the token. A successful response
also plants the relay's cookie, so one call serves the chat and the eJudge relay.
*/
export async function handleAllowance(
  call: AllowanceCall,
  options: AllowanceOptions = {},
): Promise<AllowanceResult> {
  const { body, db, env, request } = call;
  const nowMs = options.nowMs ?? Date.now();
  const visitorIp = clientIp(request);
  // The limit is one counter lookup, Turnstile an outbound request: refuse the flood first.
  const network = await consumeRateLimit(
    env.ALLOWANCE_RATE_LIMIT_PER_NETWORK,
    networkKey(visitorIp),
  );
  if (!network.allowed) {
    return rateLimited(network.retryAfterSec);
  }
  const human = await verifyHumanBrowser({ body, env, options, request, visitorIp });
  if ("status" in human) {
    return human;
  }
  const account = await sessionAccount({ body, browserId: human.browserId, db, env, nowMs });
  const policy = await loadPolicy(db);
  const fingerprint = fingerprintOf(body);
  const allowance = await signCaptchaAllowance(env, {
    browserId: human.browserId,
    fingerprint,
    nowMs,
    ttlMs: ALLOWANCE_TTL_MS,
  });
  return issuedResponse(
    {
      ...allowance,
      account,
      browserToken: human.browserToken,
      maxQuestionChars: policyQuestionLimit(policy.maxQuestionChars),
      ttlMs: ALLOWANCE_TTL_MS,
    },
    request,
  );
}
