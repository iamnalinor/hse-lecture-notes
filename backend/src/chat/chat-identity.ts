import type { ChatAllowance } from "../captcha-allowance";
import type { TrackedD1 } from "../db";
import type { Env, Tier } from "../types";

import { loadAccountTier } from "../account-tiers";
import { verifyActiveSession } from "../auth";

/** Who asks: the account of the verified session, or a guest. Read per request, never from the allowance. */
export type ChatIdentity = {
  /** Only a legacy allowance fixes the limit at issue; `null` means the current policy applies. */
  readonly maxQuestionChars: null | number;
  readonly fingerprint: string;
  readonly telegramId: null | number;
  readonly tier: Tier;
};

/** Why a verified allowance still cannot open a chat request. */
export type ChatIdentityRefusal = "client_update_required" | "session_expired";

type IdentityRequest = {
  readonly allowance: ChatAllowance;
  readonly db: TrackedD1;
  readonly env: Pick<Env, "ALLOWANCE_JWT_SECRET">;
  /** The `sessionToken` field of the `send` frame: a string, `null` for a guest, absent on an old page. */
  readonly sessionToken: null | string | undefined;
};

/**
A `send` frame says which account it speaks for. A frame without the `sessionToken` field comes
from a page older than the captcha allowance: that page renews its token without knowing it must
send the session, and would chat as a guest under an account, into threads the account cannot see.
Legacy allowances still carry their account and need no session.
*/
export async function resolveChatIdentity(
  request: IdentityRequest,
): Promise<ChatIdentity | ChatIdentityRefusal> {
  const { allowance, db, env, sessionToken } = request;
  if (allowance.legacy !== null) {
    return {
      fingerprint: allowance.fingerprint,
      maxQuestionChars: allowance.legacy.maxQuestionChars,
      telegramId: allowance.legacy.telegramId,
      tier: allowance.legacy.tier,
    };
  }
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
  return { fingerprint: allowance.fingerprint, maxQuestionChars: null, telegramId, tier };
}
