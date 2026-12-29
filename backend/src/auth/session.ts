import type { TrackedD1 } from "../db";
import type { Env, SessionJwtPayload } from "../types";

import { claimGuestThreadsStatement } from "../chat/thread-repo";
import {
  bytesToBase64Url,
  decodeJwtUnverified,
  type JwksDocument,
  signHs256Jwt,
  verifyBrowserToken,
  verifyHs256Jwt,
  verifyRs256JwtWithJwks,
} from "../crypto";
import { BROWSER_TOKEN_MESSAGE } from "../http/public-error";
import { MAX_CHAT_BODY_BYTES } from "../http/request-json";
import { loadPolicy } from "../quotas/policy";
import { claimRunningGuestRunsStatement, moveRecentRunOwnerStatement } from "../quotas/usage-repo";
import { isNonEmpty } from "../text";
import { telegramKeysFor } from "./telegram-jwks";
import { loadAccountTier } from "./tiers";

const LOGIN_FAILED_MESSAGE = "Telegram не подтвердил вход. Попробуй войти еще раз.";
const MIGRATION_IDEMPOTENCY_WINDOW_MS = 10 * 60_000;

const TURNSTILE_TIMEOUT_MS = 10_000;

export type BrowserTokenCheck =
  { status: "missing" } | { status: "ok"; browserId: string; browserToken: string };

/** Verifies only the signed token explicitly sent by the SPA from localStorage. */
export async function resolveBrowserToken(
  secret: string,
  storageToken: null | string | undefined,
): Promise<BrowserTokenCheck> {
  const verified = await verifyBrowserToken(secret, storageToken);
  return verified === null ? { status: "missing" } : { status: "ok", ...verified };
}

export type VerifiedSession = {
  browserId: string;
  loginId: string;
  issuedAt: number;
  expiresAt: number;
  telegramId: number;
  telegramName: string;
};

export async function verifyActiveSession(
  env: Pick<Env, "ALLOWANCE_JWT_SECRET">,
  sessionToken: null | string | undefined,
  expectedBrowserId: string,
  nowMs = Date.now(),
): Promise<null | VerifiedSession> {
  const payload = await verifyHs256Jwt<SessionJwtPayload>(
    env.ALLOWANCE_JWT_SECRET,
    sessionToken,
    nowMs,
  );
  if (
    payload?.typ !== "session_v2" ||
    payload.browserId !== expectedBrowserId ||
    (payload.sid !== undefined && !isNonEmpty(payload.sid)) ||
    !Number.isSafeInteger(payload.iat) ||
    payload.iat < 0 ||
    payload.iat >= payload.exp ||
    !Number.isSafeInteger(payload.exp) ||
    !Number.isSafeInteger(payload.tgId) ||
    payload.tgId <= 0 ||
    typeof payload.tgName !== "string" ||
    !isNonEmpty(payload.tgName.trim())
  ) {
    return null;
  }
  return {
    browserId: payload.browserId,
    loginId: payload.sid ?? String(payload.iat),
    issuedAt: payload.iat * 1000,
    telegramId: payload.tgId,
    telegramName: payload.tgName,
    expiresAt: payload.exp * 1000,
  };
}

/** A new login gets a distinct id even for the same account and second. Renewal keeps it. */
export async function issueSession(
  env: Pick<Env, "ALLOWANCE_JWT_SECRET">,
  account: { telegramId: number; telegramName: string; browserId: string; loginId?: string },
  { sessionTtlMs, nowMs }: { sessionTtlMs: number; nowMs: number },
): Promise<{ sessionToken: string; expiresAt: number }> {
  const exp = Math.floor((nowMs + sessionTtlMs) / 1000);
  const sessionToken = await signHs256Jwt(env.ALLOWANCE_JWT_SECRET, {
    typ: "session_v2",
    sid: account.loginId ?? crypto.randomUUID(),
    tgId: account.telegramId,
    tgName: account.telegramName,
    browserId: account.browserId,
    iat: Math.floor(nowMs / 1000),
    exp,
  } satisfies SessionJwtPayload);
  return { sessionToken, expiresAt: exp * 1000 };
}

export async function sessionRenewal(
  env: Pick<Env, "ALLOWANCE_JWT_SECRET">,
  session: null | VerifiedSession,
  sessionTtlMs: number,
): Promise<{ renewedSessionToken?: string }> {
  // The token may have expired while reading D1.
  const nowMs = Date.now();
  if (session === null || session.expiresAt <= nowMs || nowMs - session.issuedAt < 86_400_000) {
    return {};
  }
  try {
    const { sessionToken } = await issueSession(env, session, { nowMs, sessionTtlMs });
    return { renewedSessionToken: sessionToken };
  } catch {
    // A failed refresh must not hide an otherwise valid page of history.
    return {};
  }
}

export function policyQuestionLimit(configured: number): number {
  if (!Number.isSafeInteger(configured) || configured < 1) {
    throw new Error("Invalid policy.maxQuestionChars");
  }
  return Math.min(configured, MAX_CHAT_BODY_BYTES);
}

export type TurnstileVerifyResult = {
  ok: boolean;
  reason?: string;
};

export async function verifyTurnstileToken(
  env: Pick<Env, "TURNSTILE_EXPECTED_HOSTNAMES" | "TURNSTILE_SECRET_KEY">,
  token: string,
  remoteIp: string,
  fetchImpl: typeof fetch = fetch,
): Promise<TurnstileVerifyResult> {
  if (!isNonEmpty(token) || token.length > 2048) {
    return { ok: false, reason: "missing_turnstile_token" };
  }

  const form = new URLSearchParams({
    secret: env.TURNSTILE_SECRET_KEY,
    response: token,
    ...(isNonEmpty(remoteIp) && { remoteip: remoteIp }),
  });

  let data: {
    success?: boolean;
    hostname?: string;
    "error-codes"?: string[];
  };
  try {
    const resp = await fetchImpl("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: form.toString(),
      signal: AbortSignal.timeout(TURNSTILE_TIMEOUT_MS),
    });
    if (!resp.ok) {
      return { ok: false, reason: `siteverify_http_${resp.status}` };
    }
    data = await resp.json();
  } catch {
    // A timeout, a broken connection or a body that is not JSON.
    return { ok: false, reason: "siteverify_unavailable" };
  }

  if (data.success !== true) {
    return { ok: false, reason: (data["error-codes"] ?? ["turnstile_failed"]).join(",") };
  }

  const allowedHosts = new Set(
    env.TURNSTILE_EXPECTED_HOSTNAMES.split(",")
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean),
  );

  // Cloudflare dummy test keys return hostname "example.com" — only check when non-empty
  return isNonEmpty(data.hostname) &&
    allowedHosts.size > 0 &&
    !allowedHosts.has(data.hostname.toLowerCase())
    ? { ok: false, reason: `unexpected_hostname:${data.hostname}` }
    : { ok: true };
}

export type TelegramIdClaims = {
  iss?: string;
  aud?: (number | string)[] | number | string;
  exp?: number;
  id?: number | string;
  name?: string;
  preferred_username?: string;
  [key: string]: unknown;
};

export async function verifyTelegramIdToken(
  env: Pick<Env, "TELEGRAM_CLIENT_ID" | "TELEGRAM_ISSUER" | "TELEGRAM_JWKS_URL">,
  idToken: string,
  nowMs = Date.now(),
  fetchImpl: typeof fetch = fetch,
  jwksOverride?: JwksDocument,
): Promise<null | { telegramId: number; telegramName: string; expiresAt: number }> {
  // A deployment may lack the variable whatever the type says.
  const expectedAud = (env as Partial<typeof env>).TELEGRAM_CLIENT_ID?.trim();
  const parsed = decodeJwtUnverified(idToken);
  // A token payload may be any JSON value, including null.
  const claims = parsed?.payload as null | TelegramIdClaims | undefined;
  if (
    claims === null ||
    claims === undefined ||
    !isNonEmpty(expectedAud) ||
    parsed?.header.alg !== "RS256" ||
    claims.iss !== env.TELEGRAM_ISSUER ||
    typeof claims.exp !== "number" ||
    !Number.isFinite(claims.exp * 1000) ||
    claims.exp * 1000 <= nowMs
  ) {
    return null;
  }
  const audiences = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  const isForThisClient = audiences.some(
    (aud) => (typeof aud === "number" || typeof aud === "string") && String(aud) === expectedAud,
  );
  if (!isForThisClient) {
    return null;
  }

  // Match strictly on numeric claim `id` (NOT `sub`)
  const rawId = claims.id;
  const textId = typeof rawId === "string" && /^\d+$/.test(rawId) ? Number(rawId) : NaN;
  const telegramId = typeof rawId === "number" ? rawId : textId;
  // JWT signatures use unpadded base64url.
  if (
    !Number.isSafeInteger(telegramId) ||
    telegramId <= 0 ||
    idToken !== `${parsed.signingInput}.${bytesToBase64Url(parsed.signature)}`
  ) {
    return null;
  }

  // Reject malformed claims locally. Only a verified signature can authorize login.
  const jwks =
    jwksOverride ??
    (await telegramKeysFor(parsed.header.kid, env.TELEGRAM_JWKS_URL, { fetchImpl, nowMs }));
  if ((await verifyRs256JwtWithJwks<TelegramIdClaims>(idToken, jwks)) === null) {
    return null;
  }

  const name = typeof claims.name === "string" ? claims.name.trim() : "";
  const username =
    typeof claims.preferred_username === "string" ? claims.preferred_username.trim() : "";
  const fallbackName = isNonEmpty(username) ? username : `Пользователь ${telegramId}`;
  const telegramName = isNonEmpty(name) ? name : fallbackName;

  return { telegramId, telegramName, expiresAt: claims.exp * 1000 };
}

// =============================================================================
// Endpoint handlers
// =============================================================================

export async function handleTelegramLogin(
  env: Env,
  db: TrackedD1,
  request: Request,
  body: { telegramIdToken?: string },
  options: { nowMs?: number; fetchImpl?: typeof fetch; jwksOverride?: JwksDocument } = {},
): Promise<{ status: number; body: Record<string, unknown> }> {
  const nowMs = options.nowMs ?? Date.now();
  const btCheck = await resolveBrowserToken(
    env.BROWSER_TOKEN_SECRET,
    request.headers.get("X-Browser-Token"),
  );
  if (btCheck.status === "missing") {
    return {
      status: 401,
      body: { code: "browser_token_required", message: BROWSER_TOKEN_MESSAGE },
    };
  }

  if (!isNonEmpty(body.telegramIdToken) || typeof body.telegramIdToken !== "string") {
    return {
      status: 400,
      body: { code: "missing_telegram_token", message: LOGIN_FAILED_MESSAGE },
    };
  }

  const verified = await verifyTelegramIdToken(
    env,
    body.telegramIdToken,
    nowMs,
    options.fetchImpl ?? fetch,
    options.jwksOverride,
  );
  if (verified === null) {
    return {
      status: 401,
      body: { code: "invalid_telegram_token", message: LOGIN_FAILED_MESSAGE },
    };
  }

  const policy = await loadPolicy(db);
  const tier = await loadAccountTier(db, verified.telegramId);

  const issued = await issueSession(
    env,
    { ...verified, browserId: btCheck.browserId },
    {
      nowMs,
      sessionTtlMs: policy.sessionTtlMs,
    },
  );

  if (verified.expiresAt <= Date.now()) {
    return {
      status: 401,
      body: { code: "invalid_telegram_token", message: LOGIN_FAILED_MESSAGE },
    };
  }
  // Claim guest threads, running requests and recent retry keys in one transaction.
  const owner = { telegramId: verified.telegramId, browserId: btCheck.browserId, nowMs };
  await db.batch([
    claimGuestThreadsStatement(db, owner),
    claimRunningGuestRunsStatement(db, owner),
    moveRecentRunOwnerStatement(db, {
      fromOwnerKey: `br:${owner.browserId}`,
      toOwnerKey: `tg:${owner.telegramId}`,
      createdSince: nowMs - MIGRATION_IDEMPOTENCY_WINDOW_MS,
      nowMs,
    }),
  ]);

  return {
    status: 200,
    body: {
      ...issued,
      browserToken: btCheck.browserToken,
      tier,
      user: { id: verified.telegramId, name: verified.telegramName },
    },
  };
}
