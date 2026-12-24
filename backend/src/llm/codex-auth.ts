import type { TrackedD1 } from "../db";
import type { Env, FetchLike } from "../types";

import { decodeJwtUnverified, decryptJsonAesGcm, encryptJsonAesGcm, randomToken } from "../crypto";
import { didSendOwnerAlert } from "../ops/telegram-alerts";
import { textOrEmpty, settled } from "../promises";
import { isNonEmpty } from "../text";
import {
  acquireRefreshLease,
  type CodexCredentialsRow,
  markNeedsReauth,
  readCredentialsRow,
  releaseRefreshLease,
  saveRotatedCredentials,
} from "./credentials-repo";

export type CodexCredentialsPayload = {
  accessToken: string;
  refreshToken: string;
  accountId: string;
  expiresAt: number; // ms epoch
};

const REFRESH_SKEW_MS = 5 * 60 * 1000; // refresh 5 min before expiry
const LEASE_TTL_MS = 20_000;
const WAIT_FOR_LEASE_MAX_MS = 6000;
const WAIT_POLL_MS = 250;

export class CodexAuthError extends Error {
  readonly code: "oauth_needs_reauth" | "oauth_unavailable";

  constructor(code: "oauth_needs_reauth" | "oauth_unavailable", message: string) {
    super(message);
    this.code = code;
  }
}

export function extractChatGptAccountId(accessToken: string): null | string {
  const parsed = decodeJwtUnverified(accessToken);
  if (parsed === null) {
    return null;
  }
  const payload = parsed.payload as Record<string, unknown>;
  const authClaim = payload["https://api.openai.com/auth"] as Record<string, unknown> | undefined;
  if (
    (authClaim ?? null) !== null &&
    typeof authClaim?.chatgpt_account_id === "string" &&
    isNonEmpty(authClaim.chatgpt_account_id)
  ) {
    return authClaim.chatgpt_account_id;
  }
  if (typeof payload.chatgpt_account_id === "string" && payload.chatgpt_account_id !== "") {
    return payload.chatgpt_account_id;
  }
  return null;
}

async function sleep(ms: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

export async function getValidCodexCredentials(
  env: Pick<
    Env,
    | "CODEX_CREDENTIALS_ENCRYPTION_KEY"
    | "CODEX_OAUTH_CLIENT_ID"
    | "CODEX_TOKEN_URL"
    | "OWNER_TELEGRAM_ID"
    | "TELEGRAM_BOT_TOKEN"
  >,
  db: TrackedD1,
  options: { forceRefresh?: boolean; now?: () => number; fetchImpl?: FetchLike } = {},
): Promise<CodexCredentialsPayload> {
  const now = options.now ?? (() => Date.now());
  const fetchImpl: FetchLike =
    options.fetchImpl ?? (async (input, init) => await globalThis.fetch(input, init));

  const row = await readCredentialsRow(db);
  if (row === null) {
    throw new CodexAuthError("oauth_needs_reauth", "codex_credentials table is not seeded");
  }
  if (row.status === "needs_reauth") {
    throw new CodexAuthError(
      "oauth_needs_reauth",
      "Codex OAuth credentials require re-authentication",
    );
  }

  const creds = await decryptJsonAesGcm<CodexCredentialsPayload>(
    env.CODEX_CREDENTIALS_ENCRYPTION_KEY,
    row.encrypted_payload,
  );

  const shouldRefresh =
    options.forceRefresh === true ||
    !isNonEmpty(creds.accessToken) ||
    !isNonEmpty(creds.accountId) ||
    creds.expiresAt <= now() + REFRESH_SKEW_MS;

  return shouldRefresh ? await refreshWithLease(env, db, row, creds, now, fetchImpl) : creds;
}

async function refreshWithLease(
  env: Pick<
    Env,
    | "CODEX_CREDENTIALS_ENCRYPTION_KEY"
    | "CODEX_OAUTH_CLIENT_ID"
    | "CODEX_TOKEN_URL"
    | "OWNER_TELEGRAM_ID"
    | "TELEGRAM_BOT_TOKEN"
  >,
  db: TrackedD1,
  initialRow: CodexCredentialsRow,
  initialCreds: CodexCredentialsPayload,
  now: () => number,
  fetchImpl: FetchLike,
): Promise<CodexCredentialsPayload> {
  const leaseOwner = `lease_${randomToken(12)}`;
  const startNow = now();

  const acquireRes = await acquireRefreshLease(db, {
    owner: leaseOwner,
    until: startNow + LEASE_TTL_MS,
    version: initialRow.version,
    nowMs: startNow,
  });

  const hasAcquired = acquireRes.meta.changes === 1;

  if (!hasAcquired) {
    // Another worker/DO holds the refresh lease: wait for version bump
    const deadline = now() + WAIT_FOR_LEASE_MAX_MS;
    while (now() < deadline) {
      await sleep(WAIT_POLL_MS);
      const latest = await readCredentialsRow(db);
      if (latest === null) {
        break;
      }
      if (latest.status === "needs_reauth") {
        throw new CodexAuthError(
          "oauth_needs_reauth",
          "Codex OAuth credentials require re-authentication",
        );
      }
      if (latest.version > initialRow.version) {
        return await decryptJsonAesGcm<CodexCredentialsPayload>(
          env.CODEX_CREDENTIALS_ENCRYPTION_KEY,
          latest.encrypted_payload,
        );
      }
      if (latest.lease_until < now()) {
        // Previous lease expired, retry once cleanly
        const latestCreds = await decryptJsonAesGcm<CodexCredentialsPayload>(
          env.CODEX_CREDENTIALS_ENCRYPTION_KEY,
          latest.encrypted_payload,
        );
        return await refreshWithLease(env, db, latest, latestCreds, now, fetchImpl);
      }
    }
    throw new CodexAuthError(
      "oauth_unavailable",
      "Timed out waiting for Codex OAuth refresh lease",
    );
  }

  // We own the lease: perform OAuth token exchange
  try {
    const body = new URLSearchParams({
      grant_type: "refresh_token",
      refresh_token: initialCreds.refreshToken,
      client_id: env.CODEX_OAUTH_CLIENT_ID,
    });

    const resp = await fetchImpl(env.CODEX_TOKEN_URL, {
      method: "POST",
      redirect: "manual",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: body.toString(),
      signal: AbortSignal.timeout(LEASE_TTL_MS / 2),
    });

    if (resp.status >= 300 && resp.status < 400) {
      await settled(resp.body?.cancel());
      throw new CodexAuthError(
        "oauth_unavailable",
        `Codex OAuth unexpected redirect (${resp.status})`,
      );
    }
    if (!resp.ok) {
      const errText = await textOrEmpty(resp);
      const isTerminal =
        resp.status === 400 ||
        resp.status === 401 ||
        errText.includes("invalid_grant") ||
        errText.includes("refresh_token_reused");

      if (isTerminal) {
        const marked = await markNeedsReauth(db, {
          owner: leaseOwner,
          version: initialRow.version,
          updatedAt: now(),
          aliveAt: now(),
        });
        if (marked.meta.changes === 0) {
          throw new CodexAuthError("oauth_unavailable", "Refresh lease expired");
        }
        await didSendOwnerAlert(
          env,
          db,
          "lastOauthErrorAt",
          `Codex OAuth refresh failed permanently (${resp.status}). Re-seed refresh_token via scripts/admin.ts.`,
          now(),
          fetchImpl,
        );
        throw new CodexAuthError(
          "oauth_needs_reauth",
          `Codex OAuth refresh failed permanently (${resp.status})`,
        );
      }

      throw new CodexAuthError(
        "oauth_unavailable",
        `Codex OAuth transient failure (${resp.status})`,
      );
    }

    const tokenJson: {
      access_token?: string;
      refresh_token?: string;
      expires_in?: number;
    } = await resp.json();

    if (!isNonEmpty(tokenJson.access_token)) {
      throw new CodexAuthError("oauth_unavailable", "Codex OAuth response missing access_token");
    }

    const claimedId = extractChatGptAccountId(tokenJson.access_token);
    const accountId = [claimedId, initialCreds.accountId].find((id) => isNonEmpty(id)) ?? "";

    const updatedCreds: CodexCredentialsPayload = {
      accessToken: tokenJson.access_token,
      refreshToken: isNonEmpty(tokenJson.refresh_token)
        ? tokenJson.refresh_token
        : initialCreds.refreshToken,
      accountId,
      expiresAt: now() + Math.max(60, tokenJson.expires_in ?? 3600) * 1000,
    };

    const encrypted = await encryptJsonAesGcm(env.CODEX_CREDENTIALS_ENCRYPTION_KEY, updatedCreds);

    // A rotated pair supersedes the source version even if the lease changed hands.
    // A newer saved pair or an admin reseed always wins. Late errors are owner-fenced above.
    const saved = await saveRotatedCredentials(db, {
      encryptedPayload: encrypted,
      version: initialRow.version,
      nowMs: now(),
    });

    if (saved.meta.changes === 0) {
      const latest = await readCredentialsRow(db);
      if (latest !== null && latest.version > initialRow.version && latest.status === "ok") {
        // eslint-disable-next-line @typescript-eslint/return-await -- a decryption failure must reach the caller as it is, not as this block's refresh error
        return decryptJsonAesGcm(env.CODEX_CREDENTIALS_ENCRYPTION_KEY, latest.encrypted_payload);
      }
      throw new CodexAuthError("oauth_unavailable", "Credential version changed during refresh");
    }
    return updatedCreds;
  } catch (error) {
    await releaseRefreshLease(db, { owner: leaseOwner, nowMs: now() });
    if (error instanceof CodexAuthError) {
      throw error;
    }
    throw new CodexAuthError(
      "oauth_unavailable",
      `Codex OAuth refresh network error: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}
