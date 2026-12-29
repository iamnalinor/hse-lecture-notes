import { z } from "zod";

import type { ChatDegraded } from "#web/domain/chat/model.ts";

import { TierSchema, UserSchema } from "./response-schemas.ts";
import { isCurrentLegacySession, isRenewal, loginKey } from "./session-key.ts";

export const KEY_AUTH = "hse_chat_auth";
export const SESSION_EXPIRED_EVENT = "hse-chat-session-expired";
const KEY_BROWSER = "hse_chat_browser_token";
const KEY_SESSION = "hse_chat_session_token";
const KEY_ALLOWANCE = "hse_chat_allowance_token";
const KEY_ALLOWANCE_EXP = "hse_chat_allowance_exp";
const KEY_USER = "hse_chat_user";
const KEY_TIER = "hse_chat_tier";
const KEY_DEGRADED = "hse_chat_degraded:";
const KEY_ALLOWANCE_RETRY = "hse_chat_allowance_retry";

const AllowanceRetrySchema = z.object({
  until: z.number(),
  data: z.object({
    code: z.string().optional().catch(undefined),
    message: z.string().optional().catch(undefined),
    detail: z.string().optional().catch(undefined),
  }),
});

const AuthSchema = z.object({
  browserToken: z.string().nullable(),
  sessionToken: z.string().nullable(),
  tier: z.union([TierSchema, z.literal("guest")]),
  user: UserSchema.nullable(),
  allowanceExpiresAt: z.number(),
  allowanceToken: z.string().nullable(),
  maxQuestionChars: z.number().int().positive().optional().catch(undefined),
});
export type StoredChatAuth = z.infer<typeof AuthSchema>;

// Keep this tab usable when storage access is denied or a write exceeds the quota.
const cachedValues = new Map<string, string>();
const failedWrites = new Set<string>();

const remember = (key: string, value: null | string): void => {
  if (value === null) {
    cachedValues.delete(key);
  } else {
    cachedValues.set(key, value);
  }
};

globalThis.addEventListener("storage", (event) => {
  if (event.key === null) {
    cachedValues.clear();
    failedWrites.clear();
  } else if (event.key.startsWith("hse_chat_")) {
    remember(event.key, event.newValue);
    failedWrites.delete(event.key);
  }
});

const safeGet = (key: string): null | string => {
  if (!failedWrites.has(key)) {
    try {
      remember(key, globalThis.localStorage.getItem(key));
    } catch {
      // The last value seen in this tab remains available.
    }
  }
  return cachedValues.get(key) ?? null;
};

const writeValue = (key: string, value: null | string): "memory" | "stored" => {
  remember(key, value);
  try {
    if (value === null) {
      globalThis.localStorage.removeItem(key);
    } else {
      globalThis.localStorage.setItem(key, value);
    }
    failedWrites.delete(key);
    return "stored";
  } catch {
    failedWrites.add(key);
    return "memory";
  }
};

const parseJson = (raw: null | string): unknown => {
  try {
    return JSON.parse(raw ?? "null") as unknown;
  } catch {
    return null;
  }
};

export const readAllowanceRetry = (now: number) => {
  const retry = AllowanceRetrySchema.safeParse(parseJson(safeGet(KEY_ALLOWANCE_RETRY))).data;
  return retry !== undefined && retry.until > now ? retry : undefined;
};

export const saveAllowanceRetry = (until: number, data: unknown): void => {
  const reason = AllowanceRetrySchema.shape.data.safeParse(data).data ?? {};
  writeValue(KEY_ALLOWANCE_RETRY, JSON.stringify({ until, data: reason }));
};

const guestAuth = (browserToken: null | string): StoredChatAuth => ({
  browserToken,
  sessionToken: null,
  tier: "guest",
  user: null,
  allowanceToken: null,
  allowanceExpiresAt: 0,
});

const readLegacyAuth = (): StoredChatAuth => {
  const browserToken = safeGet(KEY_BROWSER);
  const sessionToken = safeGet(KEY_SESSION);
  if (sessionToken !== null && !isCurrentLegacySession(sessionToken)) {
    return guestAuth(browserToken);
  }
  const expRaw = safeGet(KEY_ALLOWANCE_EXP);
  return {
    allowanceExpiresAt: expRaw !== null && /^\d+$/.test(expRaw) ? Number(expRaw) : 0,
    allowanceToken: safeGet(KEY_ALLOWANCE),
    browserToken,
    sessionToken,
    tier: TierSchema.safeParse(safeGet(KEY_TIER)).data ?? "guest",
    user: UserSchema.safeParse(parseJson(safeGet(KEY_USER))).data ?? null,
  };
};

export const readStoredAuth = (): StoredChatAuth => {
  const raw = safeGet(KEY_AUTH);
  return raw === null
    ? readLegacyAuth()
    : (AuthSchema.safeParse(parseJson(raw)).data ?? guestAuth(null));
};

const writeStoredAuth = (auth: StoredChatAuth): void => {
  if (writeValue(KEY_AUTH, JSON.stringify(auth)) === "memory") {
    return;
  }
  for (const key of [
    KEY_SESSION,
    KEY_BROWSER,
    KEY_USER,
    KEY_TIER,
    KEY_ALLOWANCE,
    KEY_ALLOWANCE_EXP,
  ]) {
    writeValue(key, null);
  }
};

export const readLoginKey = (): null | string => loginKey(readStoredAuth().sessionToken);

export const assertSameSession = (expectedLogin: null | string): StoredChatAuth => {
  const current = readStoredAuth();
  if (expectedLogin !== loginKey(current.sessionToken)) {
    throw new Error("Chat session changed");
  }
  return current;
};

export const withChatLock = async <T>(
  scope: "auth-update" | "browser-token-init" | "telegram-login" | `browser-token-init:${string}`,
  work: () => Promise<T> | T,
  signal?: AbortSignal,
): Promise<T> => {
  const locks = globalThis.navigator.locks as LockManager | undefined;
  const options = signal === undefined ? {} : { signal };
  return locks === undefined
    ? await work()
    : await locks.request(`hse-chat-${scope}`, options, work);
};

export const replaceChatAuth = async (
  expectedLogin: null | string,
  next: ((current: StoredChatAuth) => StoredChatAuth) | StoredChatAuth,
): Promise<void> => {
  await withChatLock("auth-update", () => {
    const current = assertSameSession(expectedLogin);
    const auth = typeof next === "function" ? next(current) : next;
    writeStoredAuth(auth);
    if (current.sessionToken !== null && auth.sessionToken === null) {
      globalThis.window.dispatchEvent(new Event(SESSION_EXPIRED_EVENT));
    }
  });
};

/** Only the exact credential sent may be replaced. The first tab to renew it wins. */
export const storeRenewal = async (
  sent: StoredChatAuth,
  next: string | undefined,
): Promise<void> => {
  if (next === undefined || !isRenewal(sent.sessionToken, next)) {
    return;
  }
  await withChatLock("auth-update", () => {
    const current = readStoredAuth();
    if (
      current.sessionToken === sent.sessionToken &&
      current.browserToken === sent.browserToken &&
      current.user?.id === sent.user?.id
    ) {
      writeStoredAuth({ ...current, sessionToken: next });
    }
  });
};

/** An expired account does not invalidate this browser's admission to chat and the relay. */
export const expireSession = async (
  expected: string,
  beforeExpiry?: () => void,
): Promise<"expired" | "superseded"> => {
  return await withChatLock("auth-update", () => {
    const current = readStoredAuth();
    if (current.sessionToken !== expected) {
      return "superseded";
    }
    beforeExpiry?.();
    writeStoredAuth({
      ...current,
      sessionToken: null,
      user: null,
      tier: "guest",
      maxQuestionChars: undefined,
    });
    globalThis.window.dispatchEvent(new Event(SESSION_EXPIRED_EVENT));
    return "expired";
  });
};

export const invalidateAllowance = async (rejectedToken: string): Promise<void> => {
  await withChatLock("auth-update", () => {
    const auth = readStoredAuth();
    if (auth.allowanceToken === rejectedToken) {
      writeStoredAuth({
        ...auth,
        allowanceToken: null,
        allowanceExpiresAt: 0,
      });
    }
  });
};

/**
The limit the server named in a refusal replaces the one stored with the allowance: that one was
issued up to 30 minutes ago and may belong to a policy that has changed since.
*/
export const storeQuestionLimit = async (limit: number): Promise<void> => {
  await withChatLock("auth-update", () => {
    const auth = readStoredAuth();
    if (auth.allowanceToken !== null && auth.maxQuestionChars !== limit) {
      writeStoredAuth({ ...auth, maxQuestionChars: limit });
    }
  });
};

/** Keeps already known quota information available before the next message is sent. */
export const readStoredDegraded = (): ChatDegraded => {
  try {
    const key = `${KEY_DEGRADED}${readStoredAuth().user?.id ?? "guest"}`;
    const cached = JSON.parse(safeGet(key) ?? "null") as null | {
      savedAt?: number;
      restoresAt?: number;
    };
    if (cached === null || typeof cached.savedAt !== "number") {
      return { active: false };
    }
    const expiresAt =
      typeof cached.restoresAt === "number" ? cached.restoresAt : cached.savedAt + 1_800_000;
    if (expiresAt <= Date.now()) {
      return { active: false };
    }
    return typeof cached.restoresAt === "number"
      ? { active: true, restoresAt: cached.restoresAt }
      : { active: true };
  } catch {
    return { active: false };
  }
};

export const saveDegraded = (degraded: ChatDegraded): void => {
  const key = `${KEY_DEGRADED}${readStoredAuth().user?.id ?? "guest"}`;
  writeValue(
    key,
    degraded.active
      ? JSON.stringify({ savedAt: Date.now(), restoresAt: degraded.restoresAt })
      : null,
  );
};

const LOGIN_EVENT = "hse-chat-login";

/** `storage` events reach only other tabs: this tells every chat of this one, whichever started the login. */
export const announceLogin = (): void => {
  globalThis.window.dispatchEvent(new Event(LOGIN_EVENT));
};

/** Subscribes to changes of the stored account made by other tabs, by a login or by an expired session. */
export const subscribeAuthStorage = (onChange: () => void): (() => void) => {
  const watched = new Set([KEY_AUTH, KEY_BROWSER, KEY_SESSION, KEY_USER, KEY_TIER]);
  const listener = (event: StorageEvent): void => {
    if (event.key === null || watched.has(event.key) || event.key.startsWith(KEY_DEGRADED)) {
      onChange();
    }
  };
  globalThis.window.addEventListener("storage", listener);
  globalThis.window.addEventListener(LOGIN_EVENT, onChange);
  globalThis.window.addEventListener(SESSION_EXPIRED_EVENT, onChange);
  return () => {
    globalThis.window.removeEventListener("storage", listener);
    globalThis.window.removeEventListener(LOGIN_EVENT, onChange);
    globalThis.window.removeEventListener(SESSION_EXPIRED_EVENT, onChange);
  };
};
