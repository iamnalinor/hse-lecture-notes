import { load as loadFingerprint } from "@fingerprintjs/fingerprintjs";

import { awaitWithSignal, TelegramLoginCancelled, TelegramLoginError } from "./abort.ts";
import { readAllowanceRetry } from "./storage.ts";
import { ManagedTurnstile, type TurnstileApi, type TurnstileHooks } from "./turnstile.ts";

export type { TurnstileHooks } from "./turnstile.ts";

type TelegramLoginSdk = {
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

const getWindow = (): Window & {
  Telegram?: { Login?: TelegramLoginSdk };
  turnstile?: TurnstileApi;
} => globalThis.window;

type ScriptLoad = {
  readonly loaded: Promise<void>;
  readonly complete: () => void;
  readonly discard: () => void;
};
const scripts = new Map<string, ScriptLoad>();

const TELEGRAM_SDK_URL = "https://oauth.telegram.org/js/telegram-login.js";
const TELEGRAM_SDK_ID = "hse-telegram-login-script";

const loadExternalScript = (src: string, id: string, isReady?: () => boolean): ScriptLoad => {
  const existing = scripts.get(id);
  if (existing !== undefined) {
    return existing;
  }
  const script = Object.assign(document.createElement("script"), { id, src, async: true });
  const { promise: loaded, resolve, reject } = Promise.withResolvers<undefined>();
  const complete = () => {
    resolve(undefined);
  };
  const discard = () => {
    // A late error on a detached script must not evict a newer request.
    if (scripts.get(id)?.loaded !== loaded) {
      return;
    }
    scripts.delete(id);
    script.remove();
    reject(new Error(`Failed to load ${src}`));
  };
  script.addEventListener(
    "load",
    () => {
      // A detached script can still install the SDK while a fresh request is pending.
      const current = scripts.get(id);
      if (current?.loaded === loaded || isReady?.() === true) {
        current?.complete();
      }
    },
    { once: true },
  );
  script.addEventListener("error", discard, { once: true });
  const load = { loaded, complete, discard };
  document.head.append(script);
  scripts.set(id, load);
  return load;
};

const fpCache: { value: null | string } = { value: null };

/** Loads FingerprintJS visitorId; returns "" silently if blocked by uBlock/browser privacy. */
export const getBrowserFingerprint = async (): Promise<string> => {
  if (fpCache.value !== null) {
    return fpCache.value;
  }
  try {
    const agent = await loadFingerprint({ monitoring: false });
    const result = await agent.get();
    fpCache.value = result.visitorId;
    return result.visitorId;
  } catch {
    fpCache.value = "";
    return "";
  }
};

const turnstile: { widget: ManagedTurnstile | null; mounting: null | Promise<ManagedTurnstile> } = {
  widget: null,
  mounting: null,
};

const cancellationListeners = new Set<() => void>();

export const subscribeTurnstileCancellation = (cancel: () => void): (() => void) => {
  cancellationListeners.add(cancel);
  return () => {
    cancellationListeners.delete(cancel);
  };
};

/** Cancels the application's wait, leaving background verification and the widget alive. */
export const cancelActiveTurnstile = (): void => {
  for (const cancel of cancellationListeners) {
    cancel();
  }
  turnstile.widget?.cancel();
};

const mountTurnstile = async (
  siteKey: string,
  hooks: TurnstileHooks,
): Promise<ManagedTurnstile> => {
  if (siteKey === "") {
    throw new Error("Turnstile site key is not configured");
  }
  await loadExternalScript(
    "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit",
    "hse-turnstile-script",
  ).loaded;
  const api = getWindow().turnstile;
  const container = hooks.getContainer();
  if (api === undefined || container === null) {
    throw new Error("Turnstile widget unavailable");
  }
  const widget = new ManagedTurnstile(api, container, { siteKey, hooks });
  turnstile.widget = widget;
  return widget;
};

const ensureTurnstile = async (
  siteKey: string,
  hooks: TurnstileHooks,
): Promise<ManagedTurnstile> => {
  if (turnstile.widget?.isConnected === false) {
    turnstile.widget.dispose();
    turnstile.widget = null;
  }
  if (turnstile.widget !== null) {
    turnstile.widget.updateHooks(hooks);
    return turnstile.widget;
  }
  turnstile.mounting ??= mountTurnstile(siteKey, hooks);
  try {
    const widget = await turnstile.mounting;
    widget.updateHooks(hooks);
    return widget;
  } finally {
    turnstile.mounting = null;
  }
};

/** Starts background verification on first open; never requests an allowance. */
export const warmupChatWidgets = (siteKey: string, hooks: TurnstileHooks): void => {
  void getBrowserFingerprint();
  if (readAllowanceRetry(Date.now()) === undefined) {
    void warmupTurnstile(siteKey, hooks);
  }
};

const telegramSdk = (): TelegramLoginSdk | undefined => {
  const sdk = getWindow().Telegram?.Login;
  return typeof sdk?.auth === "function" ? sdk : undefined;
};

const telegramScript = { src: TELEGRAM_SDK_URL };
const waitForTelegramSdk = async (
  purpose: "login" | "preload",
  signal?: AbortSignal,
): Promise<void> => {
  let timeout: ReturnType<typeof globalThis.setTimeout> | undefined;
  const wait = { hasTimedOut: false };
  try {
    const script = loadExternalScript(
      telegramScript.src,
      TELEGRAM_SDK_ID,
      () => telegramSdk() !== undefined,
    );
    if (purpose === "login") {
      timeout = globalThis.setTimeout(() => {
        wait.hasTimedOut = true;
        // Removing the script may still leave a request in flight for the same URL.
        telegramScript.src = `${TELEGRAM_SDK_URL}?retry=${Date.now()}`;
        script.discard();
      }, 5000);
    }
    await (signal === undefined ? script.loaded : awaitWithSignal(script.loaded, signal));
    if (telegramSdk() === undefined) {
      script.discard();
    }
  } catch {
    if (signal?.aborted === true) {
      throw new TelegramLoginCancelled();
    }
  } finally {
    globalThis.clearTimeout(timeout);
  }
  if (purpose === "login" && telegramSdk() === undefined) {
    throw new TelegramLoginError("sdk_unavailable", wait.hasTimedOut ? "timeout" : "load");
  }
};

/** A ready SDK returns null so the caller can open the popup in the click stack, without awaiting. */
export const loadTelegramSdk = (
  purpose: "login" | "preload",
  signal?: AbortSignal,
): null | Promise<void> =>
  telegramSdk() === undefined ? waitForTelegramSdk(purpose, signal) : null;

const warmupTurnstile = async (siteKey: string, hooks: TurnstileHooks): Promise<void> => {
  try {
    await ensureTurnstile(siteKey, hooks);
  } catch {
    // A subsequent action can retry loading the SDK after a network failure.
  }
};

export const requestTurnstileToken = async (
  siteKey: string,
  hooks: TurnstileHooks,
  signal: AbortSignal,
): Promise<string> => {
  const widget = await awaitWithSignal(ensureTurnstile(siteKey, hooks), signal);
  return await widget.request(signal);
};

export const requestSilentTurnstileToken = async (
  siteKey: string,
  hooks: TurnstileHooks,
  signal: AbortSignal,
): Promise<string> => {
  const widget = await awaitWithSignal(ensureTurnstile(siteKey, hooks), signal);
  return await widget.request(signal, { isSilent: true });
};

// After a blocked in-app request the SDK ignores further auth calls until reload.
const blockedLogins = new WeakSet<TelegramLoginSdk>();

// Telegram never calls back when the browser refuses window.open. In-app auth uses fetch instead.
const didStartTelegramAuth = (
  sdk: TelegramLoginSdk,
  clientId: string,
  onResult: Parameters<TelegramLoginSdk["auth"]>[1],
): boolean => {
  const originalOpen = globalThis.open;
  const attempt = { wasBlocked: false };
  try {
    globalThis.window.open = (...args) => {
      const popup = originalOpen.call(globalThis.window, ...args);
      attempt.wasBlocked = popup === null;
      return popup;
    };
    sdk.auth({ client_id: clientId, scope: ["profile"] }, onResult);
  } finally {
    globalThis.window.open = originalOpen;
  }
  if (attempt.wasBlocked) {
    sdk.close?.();
  }
  return !attempt.wasBlocked;
};

/** Opens Telegram OIDC popup via `telegram-login.js` with `scope: ["profile"]` on the original click when preloaded. */
export const openTelegramLoginPopup = async (
  clientId: string,
  didWaitForSdk = false,
): Promise<string> => {
  if (clientId === "") {
    throw new Error("Telegram client ID is not configured");
  }
  const sdk = telegramSdk();
  if (sdk === undefined) {
    throw new Error("Telegram Login SDK unavailable");
  }
  if (blockedLogins.has(sdk)) {
    throw new TelegramLoginError("blocked");
  }
  // The SDK can leave in-app login pending without calling back on network errors.
  const attempt = new AbortController();
  const timeout = globalThis.setTimeout(() => {
    attempt.abort(new TelegramLoginError("timeout"));
  }, 180_000);
  document.addEventListener(
    "securitypolicyviolation",
    (event) => {
      if (
        !(
          event.disposition === "enforce" &&
          event.effectiveDirective === "connect-src" &&
          (event.blockedURI === "https://oauth.telegram.org" ||
            event.blockedURI.startsWith("https://oauth.telegram.org/"))
        )
      ) {
        return;
      }

      blockedLogins.add(sdk);
      attempt.abort(new TelegramLoginError("blocked"));
    },
    { signal: attempt.signal },
  );
  const token = new Promise<string>((resolve, reject) => {
    const didStart = didStartTelegramAuth(sdk, clientId, (result) => {
      if (
        result === false ||
        result === null ||
        result.error === "popup_closed" ||
        result.error === "access_denied"
      ) {
        reject(new TelegramLoginCancelled());
        return;
      }
      if (typeof result.id_token === "string" && result.id_token !== "") {
        resolve(result.id_token);
        return;
      }
      reject(new TelegramLoginError("missing_token"));
    });
    if (!didStart) {
      reject(new TelegramLoginError(didWaitForSdk ? "activation_expired" : "popup_blocked"));
    }
  });
  try {
    return await awaitWithSignal(token, attempt.signal);
  } finally {
    globalThis.clearTimeout(timeout);
    attempt.abort();
  }
};
