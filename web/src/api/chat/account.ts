import { type ChatTier, type ChatUser, resolveQuestionLimit } from "#web/domain/chat/model.ts";

import type { TurnstileHooks } from "./widgets.ts";

import { type BrowserAccess, ensureBrowserAllowance } from "./access.ts";
import { apiJson, isExpiredSession } from "./http.ts";
import { accountHints } from "./response-schemas.ts";
import { announceLogin, assertSameSession, readStoredAuth, replaceChatAuth } from "./storage.ts";

export type ChatAccess = BrowserAccess & {
  readonly maxQuestionChars?: number | undefined;
  readonly tier: ChatTier;
  readonly user: ChatUser | null;
};

/** Only a verified session refusal ends a sign-in. Account lookup failures leave admission to the server. */
const readAccount = async (access: BrowserAccess, signal?: AbortSignal) => {
  const timeout = AbortSignal.timeout(1500);
  try {
    const response = await apiJson("/v1/account", {
      method: "GET",
      headers: { "X-Allowance-Token": access.allowanceToken },
      signal: signal === undefined ? timeout : AbortSignal.any([signal, timeout]),
    });
    if (isExpiredSession(response)) {
      return "expired" as const;
    }
    return response.ok ? accountHints.safeParse(response.data).data : undefined;
  } catch {
    return;
  }
};

const currentAccess = (proof: BrowserAccess, sessionToken: null | string): ChatAccess => {
  assertSameSession(sessionToken);
  const { user, tier, maxQuestionChars } = readStoredAuth();
  return { ...proof, user, tier, maxQuestionChars };
};

const saveAccount = async (
  access: ChatAccess,
  sessionToken: null | string,
  account: ReturnType<typeof accountHints.parse>,
): Promise<ChatAccess> => {
  await replaceChatAuth(sessionToken, (current) =>
    current.allowanceToken === access.allowanceToken && current.maxQuestionChars === undefined
      ? { ...current, ...account }
      : current,
  );
  const updated = currentAccess(access, sessionToken);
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
  const { sessionToken } = readStoredAuth();
  const proof = await ensureBrowserAllowance(hooks, options);
  const access = currentAccess(proof, sessionToken);
  if (access.maxQuestionChars !== undefined) {
    return access;
  }
  const account = await readAccount(access, options.signal);
  options.signal?.throwIfAborted();
  assertSameSession(sessionToken);
  if (account === "expired" && sessionToken !== null) {
    await replaceChatAuth(sessionToken, (current) => ({
      ...current,
      sessionToken: null,
      user: null,
      tier: "guest",
      maxQuestionChars: undefined,
    }));
    // Do not silently submit the pending question as a guest.
    throw new Error("Chat session changed");
  }
  return account === undefined ||
    account === "expired" ||
    (account.user === null) !== (sessionToken === null)
    ? { ...access, maxQuestionChars: resolveQuestionLimit() }
    : await saveAccount(access, sessionToken, account);
};
