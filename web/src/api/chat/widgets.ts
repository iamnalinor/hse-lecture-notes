import { load as loadFingerprint } from "@fingerprintjs/fingerprintjs";

import { awaitWithSignal, TelegramLoginCancelled, TelegramLoginError } from "./abort.ts";
import { readAllowanceRetry } from "./storage.ts";
import { isLoginBlocked, startLoginAttempt, type TelegramLoginSdk } from "./telegram-attempt.ts";
import { ManagedTurnstile, type TurnstileApi, type TurnstileHooks } from "./turnstile.ts";

export type { TurnstileHooks } from "./turnstile.ts";

const getWindow = (): Window & {
  Telegram?: { Login?: TelegramLoginSdk };
  turnstile?: TurnstileApi;
} => globalThis.window;

const scripts = new Map<string, Promise<void>>();

const TELEGRAM_SDK_URL = "https://oauth.telegram.org/js/telegram-login.js";
const TELEGRAM_SDK_ID = "hse-telegram-login-script";

/** Lets the next `loadExternalScript` request the script again. */
const forgetScript = (id: string): void => {
  document.querySelector(`#${id}`)?.remove();
  scripts.delete(id);
};

const loadExternalScript = (src: string, id: string): Promise<void> => {
  const existing = scripts.get(id);
  if (existing !== undefined) {
    return existing;
  }
  const script = Object.assign(document.createElement("script"), { id, src, async: true });
  const { promise, resolve, reject } = Promise.withResolvers<undefined>();
  script.addEventListener(
    "load",
    () => {
      resolve(undefined);
    },
    { once: true },
  );
  script.addEventListener(
    "error",
    () => {
      forgetScript(id);
      reject(new Error(`Failed to load ${src}`));
    },
    { once: true },
  );
  document.head.append(script);
  scripts.set(id, promise);
  return promise;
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
  );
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

/**
How long a click on a login button may wait for the SDK. The load itself has no limit: it starts when the chat
opens and disturbs nobody until the click. A blocked request may hang for much longer than this.
*/
const TELEGRAM_SDK_WAIT_MS = 3000;

type TelegramLoad = { hasFailed: boolean; readonly finished: Promise<void> };
const telegram: { load: null | TelegramLoad } = { load: null };

const startTelegramLoad = (): TelegramLoad => {
  // Telegram lets browsers cache the script for days. A cached copy would load while Telegram itself is blocked
  // and open an empty window, so the address is new every time: a loaded script means the site is reachable.
  const script = loadExternalScript(`${TELEGRAM_SDK_URL}?t=${String(Date.now())}`, TELEGRAM_SDK_ID);
  const finish = async (): Promise<void> => {
    try {
      await script;
    } catch {
      // The missing SDK below covers a failed request too.
    }
    load.hasFailed = telegramSdk() === undefined;
    if (load.hasFailed) {
      forgetScript(TELEGRAM_SDK_ID);
    }
  };
  const load: TelegramLoad = { hasFailed: false, finished: finish() };
  telegram.load = load;
  return load;
};

const waitForTelegramSdk = async (signal?: AbortSignal): Promise<void> => {
  const { finished } = telegram.load ?? startTelegramLoad();
  const { promise: timedOut, resolve } = Promise.withResolvers<undefined>();
  const timeout = globalThis.setTimeout(() => {
    resolve(undefined);
  }, TELEGRAM_SDK_WAIT_MS);
  const settled = Promise.race([finished, timedOut]);
  try {
    await (signal === undefined ? settled : awaitWithSignal(settled, signal));
  } catch {
    throw new TelegramLoginCancelled();
  } finally {
    globalThis.clearTimeout(timeout);
  }
  if (telegramSdk() === undefined) {
    throw new TelegramLoginError("sdk_unavailable");
  }
};

/** Starts loading the SDK when the chat opens, again if the previous load failed. */
export const preloadTelegramSdk = (): void => {
  if (telegramSdk() === undefined && telegram.load?.hasFailed !== false) {
    startTelegramLoad();
  }
};

/**
Waits up to three seconds for the load started by `preloadTelegramSdk` and rejects at once if it has already failed.
A ready SDK returns null so the caller can open the popup in the click stack, without awaiting.
*/
export const loadTelegramSdk = (signal?: AbortSignal): null | Promise<void> =>
  telegramSdk() === undefined ? waitForTelegramSdk(signal) : null;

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
  { didWaitForSdk = false, signal }: { didWaitForSdk?: boolean; signal?: AbortSignal } = {},
): Promise<string> => {
  if (clientId === "") {
    throw new Error("Telegram client ID is not configured");
  }
  const sdk = telegramSdk();
  if (sdk === undefined) {
    throw new Error("Telegram Login SDK unavailable");
  }
  if (isLoginBlocked(sdk)) {
    throw new TelegramLoginError("blocked");
  }
  const attempt = startLoginAttempt(sdk, signal);
  const token = new Promise<string>((resolve, reject) => {
    const didStart = didStartTelegramAuth(sdk, clientId, (result) => {
      if (
        result === false ||
        result === null ||
        result.error === "popup_closed" ||
        result.error === "access_denied"
      ) {
        reject(new TelegramLoginCancelled("popup"));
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
    attempt.finish();
  }
};
