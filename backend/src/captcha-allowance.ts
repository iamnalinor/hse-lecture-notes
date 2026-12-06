import type { TrackedD1 } from "./db";
import type { CaptchaAllowanceJwtPayload, Env, LegacyAllowanceJwtPayload, Tier } from "./types";

import { loadAccountTier } from "./account-tiers";
import { isBrowserId, verifyHs256Jwt } from "./crypto";
import { MAX_CHAT_BODY_BYTES } from "./request-json";

/** Any allowance the secret has signed. Which one it is decides who may use it, and how. */
type AnyAllowanceJwtPayload = CaptchaAllowanceJwtPayload | LegacyAllowanceJwtPayload;

type LegacyAccountAllowance = Extract<LegacyAllowanceJwtPayload, { typ: "account_allowance_v2" }>;

/** The relay's whole view of an allowance: which browser passed Turnstile. */
export type CaptchaAllowance = { readonly browserId: string };

/**
The strict check for everything outside the chat. It accepts the current `typ` only: an allowance
of a legacy type was issued for the chat and must not become a relay ticket here.
*/
export async function verifyCaptchaAllowance(
  env: Pick<Env, "ALLOWANCE_JWT_SECRET">,
  token: null | string | undefined,
  nowMs = Date.now(),
): Promise<CaptchaAllowance | null> {
  const payload = await verifyHs256Jwt<AnyAllowanceJwtPayload>(
    env.ALLOWANCE_JWT_SECRET,
    token,
    nowMs,
  );
  return payload === null || !isCurrentAllowance(payload) ? null : { browserId: payload.browserId };
}

/** The current type, a browser id usable as a key, and real numbers for both times. */
function isCurrentAllowance(
  payload: AnyAllowanceJwtPayload,
): payload is CaptchaAllowanceJwtPayload {
  return (
    payload.typ === "captcha_allowance" &&
    isBrowserId(payload.browserId) &&
    Number.isSafeInteger(payload.iat) &&
    Number.isSafeInteger(payload.exp)
  );
}

/** What a legacy allowance still carries: an account, and the question limit fixed at issue. */
type LegacyChatGrants = {
  readonly maxQuestionChars: null | number;
  readonly telegramId: null | number;
  readonly tier: Tier;
};

/** What the chat may take from a verified allowance. */
export type ChatAllowance = {
  readonly browserId: string;
  /** Empty when the browser gave no fingerprint. */
  readonly fingerprint: string;
  /**
  Account and question limit of the two `typ` values issued before the captcha allowance.
  TODO: delete this field and both legacy branches after 2027-01-15. Such a token stops being valid
  30 minutes after the deploy; by then every page holding one has reloaded.
  */
  readonly legacy: LegacyChatGrants | null;
};

const text = (value: unknown): string => (typeof value === "string" ? value : "");

/**
The chat's check of an allowance. During the transition it also accepts the two legacy `typ`
values, which carry their own account; a `captcha_allowance` never does.
*/
export async function verifyAllowanceToken(
  env: Pick<Env, "ALLOWANCE_JWT_SECRET">,
  db: TrackedD1,
  allowanceToken: null | string | undefined,
  expectedBrowserId: string,
  nowMs = Date.now(),
): Promise<ChatAllowance | null> {
  const payload = await verifyHs256Jwt<AnyAllowanceJwtPayload>(
    env.ALLOWANCE_JWT_SECRET,
    allowanceToken,
    nowMs,
  );
  if (payload?.browserId !== expectedBrowserId || !Number.isSafeInteger(payload.exp)) {
    return null;
  }
  if (payload.typ === "captcha_allowance") {
    return { browserId: payload.browserId, fingerprint: text(payload.fp), legacy: null };
  }
  return hasValidQuestionLimit(payload) ? await legacyChatAllowance(db, payload) : null;
}

/** A signed question limit, when the token has one, is a whole number the chat can work with. */
function hasValidQuestionLimit(payload: LegacyAllowanceJwtPayload): boolean {
  const { maxQuestionChars } = payload;
  return (
    maxQuestionChars === undefined ||
    (Number.isSafeInteger(maxQuestionChars) &&
      maxQuestionChars >= 1 &&
      maxQuestionChars <= MAX_CHAT_BODY_BYTES)
  );
}

/**
Legacy allowances keep the meaning they were issued with, so a page that has not reloaded chats as
before. Any other type is refused: only these two were ever issued for the chat.
*/
async function legacyChatAllowance(
  db: TrackedD1,
  payload: LegacyAllowanceJwtPayload,
): Promise<ChatAllowance | null> {
  const allowance: ChatAllowance = {
    browserId: payload.browserId,
    fingerprint: text(payload.fp),
    legacy: { maxQuestionChars: payload.maxQuestionChars ?? null, telegramId: null, tier: "guest" },
  };
  switch (payload.typ) {
    case "allowance": {
      // Pre-migration authenticated allowances had a revocable sid. Only guest tokens carry over.
      const isGuest =
        payload.tier === "guest" &&
        !("sid" in payload) &&
        !("tgId" in payload) &&
        !("tgName" in payload);
      return isGuest ? allowance : null;
    }
    case "account_allowance_v2": {
      return await accountChatAllowance(db, payload, allowance);
    }
    default: {
      return null;
    }
  }
}

/** The account of a legacy token is its `tgId`; the tier is read now, not the one signed at issue. */
async function accountChatAllowance(
  db: TrackedD1,
  payload: LegacyAccountAllowance,
  allowance: ChatAllowance,
): Promise<ChatAllowance | null> {
  const { tgId } = payload;
  if (typeof tgId !== "number" || !Number.isSafeInteger(tgId) || tgId <= 0) {
    return null;
  }
  const tier = await loadAccountTier(db, tgId);
  return {
    ...allowance,
    legacy: { maxQuestionChars: payload.maxQuestionChars ?? null, telegramId: tgId, tier },
  };
}
