const token = (iat: number, sid?: string, tgId = 1) => {
  const payload = {
    typ: "session_v2",
    browserId: "browser-e2e",
    tgId,
    tgName: tgId === 1 ? "Albert" : "Other",
    iat,
    exp: iat + 30 * 86_400,
    sid,
  };
  return `header.${btoa(JSON.stringify(payload)).replaceAll("=", "")}.signature`;
};

/** The browser compares the claims, while only the Worker verifies a JWT signature. */
export const sessionTokens = () => {
  const now = Math.floor(Date.now() / 1000);
  const old = now - 86_400;
  return {
    original: token(old),
    renewed: token(now, String(old)),
    concurrent: token(now + 1, String(old)),
    nextLogin: token(now, "next-login"),
    otherAccount: token(now, "other-account", 2),
  };
};
