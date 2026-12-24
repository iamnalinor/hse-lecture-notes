import type { CaptchaAllowance } from "../allowance/captcha";
import type { TrackedD1 } from "../db";
import type { Env, Tier } from "../types";

import { verifyActiveSession } from "../auth/session";
import { loadAccountTier } from "../auth/tiers";

/**
Who asks: the account of the verified session, or a guest. An allowance names no account, so this is
read from the session on every request.
*/
export type ChatIdentity = {
  /** The fingerprint of the allowance; only guest quotas count on it. */
  readonly fingerprint: string;
  readonly telegramId: null | number;
  readonly tier: Tier;
};

/** Why a verified allowance still cannot open a chat request. */
export type ChatIdentityRefusal = "client_update_required" | "session_expired";

type IdentityRequest = {
  readonly allowance: CaptchaAllowance;
  readonly db: TrackedD1;
  readonly env: Pick<Env, "ALLOWANCE_JWT_SECRET">;
  /** The `sessionToken` field of the `send` frame: a string, `null` for a guest, absent on an old page. */
  readonly sessionToken: null | string | undefined;
};

/**
A `send` frame says which account it speaks for, and the field is required: a page loaded before the
site sent it would chat as a guest under an account, into threads the account cannot see.
*/
export async function resolveChatIdentity(
  request: IdentityRequest,
): Promise<ChatIdentity | ChatIdentityRefusal> {
  const { allowance, db, env, sessionToken } = request;
  if (sessionToken === undefined) {
    return "client_update_required";
  }
  const session = await verifyActiveSession(env, sessionToken, allowance.browserId);
  // A named session that no longer verifies is never silently downgraded to a guest.
  if (sessionToken !== null && session === null) {
    return "session_expired";
  }
  const telegramId = session === null ? null : session.telegramId;
  const tier = session === null ? "guest" : await loadAccountTier(db, session.telegramId);
  return { fingerprint: allowance.fingerprint, telegramId, tier };
}
