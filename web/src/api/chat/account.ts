import { resolveQuestionLimit } from "#web/domain/chat/model.ts";

import type { TurnstileHooks } from "./widgets.ts";

import { type ChatAccess, ensureBrowserAllowance } from "./access.ts";
import { apiJson } from "./http.ts";
import { accountHints } from "./response-schemas.ts";
import { announceLogin, assertSameSession, readStoredAuth, replaceChatAuth } from "./storage.ts";

/** Display hints are optional. A slow account read must not hold up admission to the chat. */
const readHints = async (access: ChatAccess, signal?: AbortSignal) => {
  const timeout = AbortSignal.timeout(1500);
  try {
    const response = await apiJson("/v1/account", {
      method: "GET",
      headers: { "X-Allowance-Token": access.allowanceToken },
      signal: signal === undefined ? timeout : AbortSignal.any([signal, timeout]),
    });
    return response.ok ? accountHints.safeParse(response.data).data : undefined;
  } catch {
    return;
  }
};

/** Only chat requests account data. A relay or a login can issue the same allowance first. */
export const ensureChatAllowance = async (
  hooks: TurnstileHooks,
  options: { readonly signal?: AbortSignal; readonly onChecking?: () => void } = {},
): Promise<ChatAccess> => {
  const { sessionToken } = readStoredAuth();
  const access = await ensureBrowserAllowance(hooks, options);
  assertSameSession(sessionToken);
  if (access.maxQuestionChars !== undefined) {
    return access;
  }
  const hints = await readHints(access, options.signal);
  options.signal?.throwIfAborted();
  assertSameSession(sessionToken);
  if (hints === undefined) {
    return { ...access, maxQuestionChars: resolveQuestionLimit() };
  }
  await replaceChatAuth(sessionToken, (current) =>
    current.allowanceToken === access.allowanceToken && current.maxQuestionChars === undefined
      ? { ...current, ...hints }
      : current,
  );
  return refreshedAccess(access, sessionToken);
};

const refreshedAccess = (access: ChatAccess, sessionToken: null | string): ChatAccess => {
  assertSameSession(sessionToken);
  const current = readStoredAuth();
  if (current.tier !== access.tier) {
    announceLogin();
  }
  return { ...access, tier: current.tier, maxQuestionChars: current.maxQuestionChars };
};
