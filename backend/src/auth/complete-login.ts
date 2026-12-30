import type { TrackedD1 } from "../db";
import type { Env, SessionJwtPayload } from "../types";

import { claimGuestThreadsStatement } from "../chat/thread-repo";
import { signHs256Jwt } from "../crypto";
import { loadPolicy } from "../quotas/policy";
import { claimRunningGuestRunsStatement, moveRecentRunOwnerStatement } from "../quotas/usage-repo";
import { isNonEmpty } from "../text";
import { loadAccountTier } from "./tiers";

const MIGRATION_IDEMPOTENCY_WINDOW_MS = 10 * 60_000;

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

export function formatTelegramDisplayName(account: {
  telegramId: number;
  name?: null | string;
  username?: null | string;
}): string {
  const name = typeof account.name === "string" ? account.name.trim() : "";
  if (isNonEmpty(name)) {
    return name;
  }
  const username = typeof account.username === "string" ? account.username.trim() : "";
  return isNonEmpty(username) ? username : `Пользователь ${account.telegramId}`;
}

export type CompleteLoginInput = {
  browser: { browserId: string; browserToken: string };
  account: { telegramId: number; telegramName: string };
  nowMs: number;
  /**
  Accepts the credential once the session is ready and before guest threads migrate, so a failure
  while preparing the session does not use up a one-time code. False refuses the login.
  */
  didAcceptCredential: () => boolean | Promise<boolean>;
};

/**
Shared tail of Telegram logins (OIDC popup and bot code): loads policy and tier, signs the
browser-bound session token, migrates guest threads/runs, and returns the unified response body.
*/
export async function completeTelegramLogin(
  { env, db }: { env: Env; db: TrackedD1 },
  { browser, account, nowMs, didAcceptCredential }: CompleteLoginInput,
): Promise<null | { status: 200; body: Record<string, unknown> }> {
  const policy = await loadPolicy(db);
  const tier = await loadAccountTier(db, account.telegramId);
  const issued = await issueSession(
    env,
    { ...account, browserId: browser.browserId },
    { nowMs, sessionTtlMs: policy.sessionTtlMs },
  );

  if (!(await didAcceptCredential())) {
    return null;
  }

  // Claim guest threads, running requests and recent retry keys in one transaction.
  const owner = { telegramId: account.telegramId, browserId: browser.browserId, nowMs };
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
      browserToken: browser.browserToken,
      tier,
      user: { id: account.telegramId, name: account.telegramName },
    },
  };
}
