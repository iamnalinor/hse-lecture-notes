import type { Env } from "../types";

import { isBrowserId, verifyHs256Jwt } from "../crypto";

/** What a verified allowance says: the browser that passed Turnstile, and the fingerprint it sent. */
export type CaptchaAllowance = {
  readonly browserId: string;
  /** Empty when the browser gave no fingerprint. Only chat guest quotas read it. */
  readonly fingerprint: string;
};

/** The signed payload as it arrives, before any check: whatever its claims say. */
type SignedAllowance = {
  browserId?: unknown;
  exp?: number;
  fingerprint?: unknown;
  fp?: unknown;
  iat?: unknown;
  typ?: unknown;
};

type CurrentAllowance = SignedAllowance & {
  browserId: string;
  exp: number;
  iat: number;
  typ: "captcha_allowance";
};

/** The current type, a browser id usable as a key, and real numbers for both times. */
function isCurrentAllowance(payload: SignedAllowance): payload is CurrentAllowance {
  return (
    payload.typ === "captcha_allowance" &&
    isBrowserId(payload.browserId) &&
    Number.isSafeInteger(payload.iat) &&
    Number.isSafeInteger(payload.exp)
  );
}

const text = (value: unknown): string => (typeof value === "string" ? value : "");

/**
The one check of an allowance, for the chat and for every consumer outside it. It accepts the current
`typ` only: any other token signed with the same secret (a session, another type) is refused.
*/
export async function verifyCaptchaAllowance(
  env: Pick<Env, "ALLOWANCE_JWT_SECRET">,
  token: null | string | undefined,
  nowMs = Date.now(),
): Promise<CaptchaAllowance | null> {
  const payload = await verifyHs256Jwt<SignedAllowance>(env.ALLOWANCE_JWT_SECRET, token, nowMs);
  return payload === null || !isCurrentAllowance(payload)
    ? null
    : { browserId: payload.browserId, fingerprint: text(payload.fingerprint ?? payload.fp) };
}
