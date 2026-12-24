import { isNonEmpty } from "../text";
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
import { MAX_CHAT_BODY_BYTES } from "../http/request-json";
import { loadPolicy } from "../quotas/policy";
import { claimRunningGuestRunsStatement, moveRecentRunOwnerStatement } from "../quotas/usage-repo";
import { loadAccountTier } from "./tiers";

const MIGRATION_IDEMPOTENCY_WINDOW_MS = 10 * 60_000;

const jwksCache = new Map<string, { doc: Promise<JwksDocument>; fetchedAt: number }>();
const JWKS_CACHE_TTL_MS = 10 * 60_000;

export type BrowserTokenCheck =
  | { status: "missing" }
  | { status: "ok"; browserId: string; browserToken: string };

/** Verifies only the signed token explicitly sent by the SPA from localStorage. */
export async function resolveBrowserToken(
  secret: string,
  storageToken: null | string | undefined,
): Promise<BrowserTokenCheck> {
  const verified = await verifyBrowserToken(secret, storageToken ?? null);
  return verified !== null ? { status: "ok", ...verified } : { status: "missing" };
}

export type VerifiedSession = {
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
    payload === null ||
    payload.typ !== "session_v2" ||
    payload.browserId !== expectedBrowserId ||
    !Number.isSafeInteger(payload.exp) ||
    !Number.isSafeInteger(payload.tgId) ||
    payload.tgId <= 0 ||
    typeof payload.tgName !== "string" ||
    payload.tgName.trim() === ""
  ) {
    return null;
  }
  return {
    telegramId: payload.tgId,
    telegramName: payload.tgName,
    expiresAt: payload.exp * 1000,
  };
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
  if (token === "" || token.length > 2048) {
    return { ok: false, reason: "missing_turnstile_token" };
  }

  const form = new URLSearchParams({
    secret: env.TURNSTILE_SECRET_KEY,
    response: token,
    ...(remoteIp !== "" ? { remoteip: remoteIp } : {}),
  });

  const resp = await fetchImpl("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: form.toString(),
  });

  if (!resp.ok) {
    return { ok: false, reason: `siteverify_http_${resp.status}` };
  }

  const data = (await resp.json()) as {
    success?: boolean;
    hostname?: string;
    "error-codes"?: string[];
  };

  if (data.success !== true) {
    return { ok: false, reason: (data["error-codes"] ?? ["turnstile_failed"]).join(",") };
  }

  const allowedHosts = new Set(
    env.TURNSTILE_EXPECTED_HOSTNAMES.split(",")
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean),
  );

  // Cloudflare dummy test keys return hostname "example.com" — only check when non-empty
  if (
    isNonEmpty(data.hostname) &&
    allowedHosts.size > 0 &&
    !allowedHosts.has(data.hostname.toLowerCase())
  ) {
    return { ok: false, reason: `unexpected_hostname:${data.hostname}` };
  }

  return { ok: true };
}

async function loadTelegramJwks(
  jwksUrl: string,
  fetchImpl: typeof fetch,
  nowMs: number,
): Promise<JwksDocument> {
  const cached = jwksCache.get(jwksUrl);
  if (cached !== undefined && nowMs - cached.fetchedAt < JWKS_CACHE_TTL_MS) {
    return cached.doc;
  }
  const doc = fetchImpl(jwksUrl).then(async (resp) => {
    if (!resp.ok) {
      throw new Error(`Failed to fetch Telegram JWKS (${resp.status})`);
    }
    return (await resp.json()) as JwksDocument;
  });
  jwksCache.set(jwksUrl, { doc, fetchedAt: nowMs });
  try {
    return await doc;
  } catch (error) {
    if (jwksCache.get(jwksUrl)?.doc === doc) {
      jwksCache.delete(jwksUrl);
    }
    throw error;
  }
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
  const expectedAud = env.TELEGRAM_CLIENT_ID?.trim();
  const parsed = decodeJwtUnverified<TelegramIdClaims>(idToken);
  // A token payload may be any JSON value, including null.
  const claims: null | TelegramIdClaims | undefined = parsed?.payload;
  if (
    expectedAud === "" ||
    parsed?.header?.alg !== "RS256" ||
    claims === null ||
    claims === undefined
  ) {
    return null;
  }
  if (claims.iss !== env.TELEGRAM_ISSUER) {
    return null;
  }
  if (
    typeof claims.exp !== "number" ||
    !Number.isFinite(claims.exp * 1000) ||
    claims.exp * 1000 <= nowMs
  ) {
    return null;
  }
  const audiences = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  if (
    !audiences.some(
      (aud) => (typeof aud === "number" || typeof aud === "string") && String(aud) === expectedAud,
    )
  ) {
    return null;
  }

  // Match strictly on numeric claim `id` (NOT `sub`)
  const rawId = claims.id;
  const telegramId =
    typeof rawId === "number"
      ? rawId
      : typeof rawId === "string" && /^\d+$/.test(rawId)
        ? Number(rawId)
        : NaN;
  if (!Number.isSafeInteger(telegramId) || telegramId <= 0) {
    return null;
  }

  // JWT signatures use unpadded base64url.
  if (idToken !== `${parsed.signingInput}.${bytesToBase64Url(parsed.signature)}`) {
    return null;
  }

  // Reject malformed claims locally. Only a verified signature can authorize login.
  const jwks = jwksOverride ?? (await loadTelegramJwks(env.TELEGRAM_JWKS_URL, fetchImpl, nowMs));
  if ((await verifyRs256JwtWithJwks<TelegramIdClaims>(idToken, jwks)) === null) {
    return null;
  }

  const telegramName =
    (typeof claims.name === "string" && claims.name.trim()) ||
    (typeof claims.preferred_username === "string" && claims.preferred_username.trim()) ||
    `User ${telegramId}`;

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
      body: { code: "browser_token_required", message: "Browser token required" },
    };
  }

  if (!isNonEmpty(body.telegramIdToken) || typeof body.telegramIdToken !== "string") {
    return {
      status: 400,
      body: { code: "missing_telegram_token", message: "telegramIdToken required" },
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
      body: { code: "invalid_telegram_token", message: "Invalid Telegram ID token" },
    };
  }

  const policy = await loadPolicy(db);
  const tier = await loadAccountTier(db, verified.telegramId);

  const exp = Math.floor((nowMs + policy.sessionTtlMs) / 1000);

  const sessionToken = await signHs256Jwt<SessionJwtPayload>(env.ALLOWANCE_JWT_SECRET, {
    typ: "session_v2",
    tgId: verified.telegramId,
    tgName: verified.telegramName,
    browserId: btCheck.browserId,
    iat: Math.floor(nowMs / 1000),
    exp,
  });

  // Claim guest threads, running requests and recent retry keys in one transaction.
  const tgOwnerKey = `tg:${verified.telegramId}`;
  const brOwnerKey = `br:${btCheck.browserId}`;
  if (verified.expiresAt <= Date.now()) {
    return {
      status: 401,
      body: { code: "invalid_telegram_token", message: "Expired Telegram ID token" },
    };
  }
  await db.batch([
    claimGuestThreadsStatement(db, {
      telegramId: verified.telegramId,
      browserId: btCheck.browserId,
      nowMs,
    }),
    claimRunningGuestRunsStatement(db, {
      telegramId: verified.telegramId,
      browserId: btCheck.browserId,
      nowMs,
    }),
    moveRecentRunOwnerStatement(db, {
      fromOwnerKey: brOwnerKey,
      toOwnerKey: tgOwnerKey,
      createdSince: nowMs - MIGRATION_IDEMPOTENCY_WINDOW_MS,
      nowMs,
    }),
  ]);

  return {
    status: 200,
    body: {
      sessionToken,
      browserToken: btCheck.browserToken,
      tier,
      user: { id: verified.telegramId, name: verified.telegramName },
      expiresAt: exp * 1000,
    },
  };
}
