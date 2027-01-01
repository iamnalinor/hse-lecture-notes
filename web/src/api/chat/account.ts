import { type ChatTier, type ChatUser, resolveQuestionLimit } from "#web/domain/chat/model.ts";

import type { TurnstileHooks } from "./widgets.ts";

import { type BrowserAccess, ensureBrowserAllowance } from "./access.ts";
import { apiJson, isExpiredSession } from "./http.ts";
import { accountHints } from "./response-schemas.ts";
import { loginKey } from "./session-key.ts";
import {
  announceLogin,
  assertSameSession,
  expireSession,
  readLoginKey,
  replaceChatAuth,
  type StoredChatAuth,
  storeRenewal,
} from "./storage.ts";

export type ChatAccess = BrowserAccess & {
  readonly maxQuestionChars?: number | undefined;
  readonly tier: ChatTier;
  readonly user: ChatUser | null;
};

/** Only a verified session refusal ends a sign-in. Account lookup failures leave admission to the server. */
const readAccount = async (access: BrowserAccess, auth: StoredChatAuth, signal?: AbortSignal) => {
  const timeout = AbortSignal.timeout(1500);
  try {
    const response = await apiJson(
      "/v1/account",
      {
        method: "GET",
        headers: { "X-Allowance-Token": access.allowanceToken },
        signal: signal === undefined ? timeout : AbortSignal.any([signal, timeout]),
      },
      { auth },
    );
    if (isExpiredSession(response)) {
      return "expired" as const;
    }
    return response.ok ? accountHints.safeParse(response.data).data : undefined;
  } catch {
    return;
  }
};

const currentAccess = (proof: BrowserAccess, auth: StoredChatAuth): ChatAccess => {
  const { user, tier, maxQuestionChars } = auth;
  return { ...proof, user, tier, maxQuestionChars };
};

const isSameAccount = (auth: StoredChatAuth, user: ChatUser | null): boolean =>
  (user === null) === (auth.sessionToken === null) &&
  (auth.user === null || auth.user.id === user?.id);

const saveAccount = async (
  access: ChatAccess,
  auth: StoredChatAuth,
  { renewedSessionToken, ...account }: ReturnType<typeof accountHints.parse>,
): Promise<ChatAccess> => {
  const expectedLogin = loginKey(auth.sessionToken);
  await storeRenewal(auth, renewedSessionToken);
  await replaceChatAuth(expectedLogin, (current) =>
    current.allowanceToken === access.allowanceToken && current.maxQuestionChars === undefined
      ? { ...current, ...account }
      : current,
  );
  const updated = currentAccess(access, assertSameSession(expectedLogin));
  if (updated.tier !== access.tier || updated.user?.name !== access.user?.name) {
    announceLogin();
  }
  return updated;
};

/** Only chat requests account data. A relay or a login can issue the same allowance first. */
export const ensureChatAllowance = async (
  hooks: TurnstileHooks,
  options: { readonly signal?: AbortSignal; readonly onChecking?: () => void } = {},
): Promise<ChatAccess> => {
  const expectedLogin = readLoginKey();
  const proof = await ensureBrowserAllowance(hooks, options);
  const auth = assertSameSession(expectedLogin);
  const access = currentAccess(proof, auth);
  if (access.maxQuestionChars !== undefined) {
    return access;
  }
  const account = await readAccount(access, auth, options.signal);
  options.signal?.throwIfAborted();
  if (account === "expired" && auth.sessionToken !== null) {
    await expireSession(auth.sessionToken);
  }
  // Only an expiry of the current credential ends the login. Never fall back to a guest send.
  if (account === undefined || account === "expired" || !isSameAccount(auth, account.user)) {
    const current = assertSameSession(expectedLogin);
    return {
      ...currentAccess(proof, current),
      maxQuestionChars: resolveQuestionLimit(current.maxQuestionChars),
    };
  }
  return await saveAccount(access, auth, account);
};
