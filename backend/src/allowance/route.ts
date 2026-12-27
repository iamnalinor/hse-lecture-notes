import type { TrackedD1 } from "../db";
import type { CaptchaAllowanceJwtPayload, Env } from "../types";

import {
  resolveBrowserToken,
  type TurnstileVerifyResult,
  verifyActiveSession,
  verifyTurnstileToken,
} from "../auth/session";
import { mintBrowserToken, signHs256Jwt } from "../crypto";
import { clientIp } from "../http/ip-address";
import { RATE_LIMITED_MESSAGE } from "../http/public-error";
import { consumeRateLimit, rateLimitHeaders } from "../rate-limit/limiter";
import { networkKey } from "../rate-limit/network-key";
import { accountHints } from "./account";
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
type BrowserEnv = Pick<
  Env,
  | "ALLOWANCE_JWT_SECRET"
  | "ALLOWANCE_RATE_LIMIT_PER_NETWORK"
  | "BROWSER_TOKEN_SECRET"
  | "TURNSTILE_EXPECTED_HOSTNAMES"
  | "TURNSTILE_SECRET_KEY"
>;
type BrowserCall = {
  readonly body: AllowanceRequestBody;
  readonly env: BrowserEnv;
  readonly request: Request;
};

export type AllowanceResult = {
  readonly status: number;
  readonly body: Record<string, unknown>;
  /** `Set-Cookie` with the allowance for the relay; `Retry-After` when the limit refuses. */
  readonly headers?: Headers;
};

type Refusal = AllowanceResult & { status: 403 | 429 };
function rateLimited(retryAfterSec: number): Refusal {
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
  readonly env: BrowserEnv;
  readonly options: AllowanceOptions;
  readonly request: Request;
  readonly visitorIp: null | string;
}): Promise<HumanBrowser | Refusal> {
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

/** Signs the allowance and reports when it expires, which is also when the cookie expires. */
async function signCaptchaAllowance(
  env: Pick<Env, "ALLOWANCE_JWT_SECRET">,
  issue: {
    readonly browserId: string;
    readonly fingerprint: string;
    readonly nowMs: number;
  },
): Promise<{ allowanceExpMs: number; allowanceToken: string }> {
  const allowanceExpMs = issue.nowMs + ALLOWANCE_TTL_MS;
  const allowanceToken = await signHs256Jwt(env.ALLOWANCE_JWT_SECRET, {
    typ: "captcha_allowance",
    browserId: issue.browserId,
    ...(issue.fingerprint !== "" && { fingerprint: issue.fingerprint }),
    iat: Math.floor(issue.nowMs / 1000),
    exp: Math.floor(allowanceExpMs / 1000),
  } satisfies CaptchaAllowanceJwtPayload);
  return { allowanceExpMs, allowanceToken };
}

type Issued = {
  status: 200;
  body: {
    browserToken: string;
    allowanceToken: string;
    allowanceExpiresAt: number;
    user: null | { id: number; name: string };
  };
  headers: Headers;
};

/** No D1 binding on this path, even when the browser presents a signed session. */
export async function handleBrowserAllowance(
  call: BrowserCall,
  options: AllowanceOptions = {},
): Promise<Issued | Refusal> {
  const { body, env, request } = call;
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
  const session = await verifyActiveSession(env, body.sessionToken, human.browserId, nowMs);
  const user = session === null ? null : { id: session.telegramId, name: session.telegramName };
  const { allowanceExpMs, allowanceToken } = await signCaptchaAllowance(env, {
    browserId: human.browserId,
    fingerprint: fingerprintOf(body),
    nowMs,
  });
  return {
    status: 200,
    body: {
      browserToken: human.browserToken,
      allowanceToken,
      allowanceExpiresAt: allowanceExpMs,
      user,
    },
    headers: new Headers({
      "Set-Cookie": allowanceCookie(allowanceToken, ALLOWANCE_TTL_MS / 1000, request),
    }),
  };
}

/** Compatibility with already open pages that still expect chat hints after Turnstile. */
export async function handleAllowance(
  { db, ...call }: BrowserCall & { readonly db: TrackedD1 },
  options: AllowanceOptions = {},
): Promise<AllowanceResult> {
  const result = await handleBrowserAllowance(call, options);
  if (result.status !== 200) {
    return result;
  }
  const hints = await accountHints(db, result.body.user?.id);
  return { ...result, body: { ...result.body, ...hints } };
}
