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

/**
How long a login may wait for the SDK, counted from the start of the load and not from the click.
Where Telegram is reachable the script takes well under two seconds; a blocked request just hangs.
*/
const TELEGRAM_SDK_TIMEOUT_MS = 3000;

type TelegramLoad = {
  hasFailed: boolean;
  readonly script: ScriptLoad;
  readonly finished: Promise<void>;
};
const telegram: { load: null | TelegramLoad } = { load: null };

const startTelegramLoad = (): TelegramLoad => {
  const previous = telegram.load;
  previous?.script.discard();
  const script = loadExternalScript(
    // Removing the script may still leave a request in flight for the same URL.
    previous === null ? TELEGRAM_SDK_URL : `${TELEGRAM_SDK_URL}?retry=${Date.now()}`,
    TELEGRAM_SDK_ID,
    () => telegramSdk() !== undefined,
  );
  const { promise: timedOut, resolve } = Promise.withResolvers<undefined>();
  const timeout = globalThis.setTimeout(() => {
    resolve(undefined);
  }, TELEGRAM_SDK_TIMEOUT_MS);
  const finish = async (): Promise<void> => {
    try {
      await Promise.race([script.loaded, timedOut]);
    } catch {
      // The missing SDK below covers a failed request too.
    }
    globalThis.clearTimeout(timeout);
    // A slow script stays on the page: if it arrives later, the next click opens the popup.
    load.hasFailed = telegramSdk() === undefined;
  };
  const load: TelegramLoad = { hasFailed: false, script, finished: finish() };
  telegram.load = load;
  return load;
};

const waitForTelegramSdk = async (signal?: AbortSignal): Promise<void> => {
  const load = telegram.load ?? startTelegramLoad();
  try {
    await (signal === undefined ? load.finished : awaitWithSignal(load.finished, signal));
  } catch {
    throw new TelegramLoginCancelled();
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
Waits for the load started by `preloadTelegramSdk` and rejects at once if it has already failed.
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
