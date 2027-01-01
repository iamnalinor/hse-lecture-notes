import { TelegramLoginCancelled, TelegramLoginError } from "./abort.ts";

export type TelegramLoginSdk = {
  close?: () => void;
  auth: (
    options: {
      readonly client_id: number | string;
      readonly scope: readonly string[];
    },
    callback: (
      result: false | null | { readonly error?: string; readonly id_token?: string },
    ) => void,
  ) => void;
};

// After a blocked in-app request the SDK ignores further auth calls until reload.
const blockedLogins = new WeakSet<TelegramLoginSdk>();
// A login can outlive its chat panel. Only the latest attempt owns the popup.
const latestAttempts = new WeakMap<TelegramLoginSdk, AbortController>();

export const isLoginBlocked = (sdk: TelegramLoginSdk): boolean => blockedLogins.has(sdk);

const isBlockedTelegramRequest = (event: SecurityPolicyViolationEvent): boolean =>
  event.disposition === "enforce" &&
  event.effectiveDirective === "connect-src" &&
  (event.blockedURI === "https://oauth.telegram.org" ||
    event.blockedURI.startsWith("https://oauth.telegram.org/"));

/** Aborts its signal on timeout, a CSP block or the caller's `cancelled`. Always call `finish`. */
export const startLoginAttempt = (
  sdk: TelegramLoginSdk,
  cancelled?: AbortSignal,
): { readonly finish: () => void; readonly signal: AbortSignal } => {
  const attempt = new AbortController();
  const { signal } = attempt;
  latestAttempts.set(sdk, attempt);
  // The SDK can leave in-app login pending without calling back on network errors.
  const timeout = globalThis.setTimeout(() => {
    attempt.abort(new TelegramLoginError("timeout"));
  }, 180_000);
  cancelled?.addEventListener(
    "abort",
    () => {
      attempt.abort(new TelegramLoginCancelled());
    },
    { signal },
  );
  document.addEventListener(
    "securitypolicyviolation",
    (event) => {
      if (!isBlockedTelegramRequest(event)) {
        return;
      }

      blockedLogins.add(sdk);
      attempt.abort(new TelegramLoginError("blocked"));
    },
    { signal },
  );
  return {
    signal,
    finish: () => {
      globalThis.clearTimeout(timeout);
      // Nobody will accept the result of an abandoned attempt, so do not leave its popup open.
      if (signal.aborted && latestAttempts.get(sdk) === attempt) {
        sdk.close?.();
      }
      attempt.abort();
    },
  };
};
