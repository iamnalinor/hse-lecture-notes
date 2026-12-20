// telegram-login.js derives its OAuth origin from its own <script src>. Served from the site it
// would post to hse.nalinor.dev/auth, so the copy pins the origin. A changed upstream line fails
// the sync instead of shipping a silently broken login.
const telegramOrigin =
  "var OIDC_ORIGIN = getScriptOrigin('https://oauth.telegram.org', 'https://oauth.tg.dev');";

export const pinTelegramOrigin = (source: string): string => {
  if (source.split(telegramOrigin).length !== 2) {
    throw new Error("telegram-login.js: the OAuth origin line changed, review the new upstream");
  }
  // auth() discards the promise. Forward a failed connection to the caller
  // and unlock retries without changing the CSP or the login transport.
  const call = "openPopup(options, callback);";
  if (source.split(call).length !== 2) {
    throw new Error("telegram-login.js: the auth call changed, review the new upstream");
  }
  return source
    .replace(telegramOrigin, () => "var OIDC_ORIGIN = 'https://oauth.telegram.org';")
    .replace(
      call,
      () => `openPopup(options, callback).catch(function() {
        inAppRequestPending = false;
        if (callback) callback({error: 'connection_failed'});
      });`,
    );
};
