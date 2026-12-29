import { z } from "zod";

// These claims only correlate requests in the UI. The Worker verifies the signature and expiry.
const session = z.object({
  typ: z.literal("session_v2"),
  browserId: z.string().min(1),
  tgId: z.number().int().positive(),
  tgName: z.string().min(1),
  iat: z.number().int().nonnegative(),
  exp: z.number().int().positive(),
  sid: z.string().min(1).optional(),
});

const payloadOf = (token: string): unknown => {
  try {
    const segments = token.split(".");
    const payload = segments[1];
    return payload === undefined || segments.length !== 3 || segments.includes("")
      ? null
      : (JSON.parse(atob(payload.replaceAll("-", "+").replaceAll("_", "/"))) as unknown);
  } catch {
    return null;
  }
};

export const isCurrentLegacySession = (token: string): boolean =>
  session.pick({ typ: true }).safeParse(payloadOf(token)).success;

const identity = (token: string) => {
  const claims = session.safeParse(payloadOf(token)).data;
  if (claims === undefined) {
    return null;
  }
  const { browserId, tgId, iat, exp, sid } = claims;
  // The first renewal of a pre-sid token carries its original iat as sid.
  return { key: JSON.stringify([browserId, tgId, sid ?? String(iat)]), iat, exp };
};

export const loginKey = (token: null | string): null | string =>
  token === null ? null : (identity(token)?.key ?? token);

export const isRenewal = (original: null | string, next: null | string): next is string => {
  if (original === null || next === null || original === next) {
    return false;
  }
  const before = identity(original);
  const after = identity(next);
  return (
    before !== null && after?.key === before.key && after.iat > before.iat && after.exp > after.iat
  );
};
