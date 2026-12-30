import { load } from "@fingerprintjs/fingerprintjs";
import { expect, it, vi } from "vitest";

import { TelegramLoginCancelled, TelegramLoginError } from "#web/api/chat/abort.ts";
import {
  getBrowserFingerprint,
  loadTelegramSdk,
  openTelegramLoginPopup,
  type preloadTelegramSdk,
} from "#web/api/chat/widgets.ts";

vi.mock("@fingerprintjs/fingerprintjs", () => ({
  load: vi.fn(() => Promise.resolve({ get: () => Promise.resolve({ visitorId: "fingerprint" }) })),
}));

const telegramScript = () =>
  document.querySelector<HTMLScriptElement>("#hse-telegram-login-script");

it("opens an already loaded SDK in the click call stack", async () => {
  const auth = vi.fn((_options: unknown, done: (result: { id_token: string }) => void) => {
    done({ id_token: "signed" });
  });
  vi.stubGlobal("Telegram", { Login: { auth } });
  try {
    expect(loadTelegramSdk()).toBeNull();
    const result = openTelegramLoginPopup("123");
    expect(auth).toHaveBeenCalledExactlyOnceWith(
      { client_id: "123", scope: ["profile"] },
      expect.any(Function),
    );
    await expect(result).resolves.toBe("signed");
  } finally {
    vi.unstubAllGlobals();
  }
});

it("detects a refused popup synchronously and restores window.open for the next click", async () => {
  vi.useFakeTimers();
  const open = vi.fn().mockReturnValueOnce(null).mockReturnValueOnce({});
  const close = vi.fn();
  const auth = vi.fn((_options: unknown, done: (result: { id_token: string }) => void) => {
    if (globalThis.window.open("about:blank") !== null) {
      done({ id_token: "signed" });
    }
  });
  vi.stubGlobal("open", open);
  vi.stubGlobal("Telegram", { Login: { auth, close } });
  try {
    const refused = openTelegramLoginPopup("123");
    expect(globalThis.open).toBe(open);
    await expect(refused).rejects.toMatchObject({ reason: "popup_blocked" });
    expect(vi.getTimerCount()).toBe(0);
    expect(close).toHaveBeenCalledOnce();
    await expect(openTelegramLoginPopup("123")).resolves.toBe("signed");
    expect(open).toHaveBeenCalledTimes(2);
  } finally {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  }
});

const telegramScripts = () => document.querySelectorAll("script[src*='telegram-login.js']");

/** Runs with a fresh module, so that no load is left over from another test, and a fake clock. */
const withTelegramLoad = async (
  run: (sdk: {
    loadTelegramSdk: typeof loadTelegramSdk;
    preloadTelegramSdk: typeof preloadTelegramSdk;
  }) => Promise<void>,
): Promise<void> => {
  vi.resetModules();
  const widgets = await import("#web/api/chat/widgets.ts");
  vi.useFakeTimers();
  try {
    await run(widgets);
  } finally {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    telegramScript()?.remove();
  }
};

const installSdk = (script: HTMLScriptElement | null): void => {
  vi.stubGlobal("Telegram", { Login: { auth: vi.fn() } });
  script?.dispatchEvent(new Event("load"));
};

const unavailable = { reason: "sdk_unavailable" };

it("fails a waiting login and every later one as soon as the script fails", async () => {
  await withTelegramLoad(async ({ loadTelegramSdk, preloadTelegramSdk }) => {
    preloadTelegramSdk();
    const waiting = loadTelegramSdk();
    expect(telegramScripts()).toHaveLength(1);
    telegramScript()?.dispatchEvent(new Event("error"));
    await expect(waiting).rejects.toMatchObject(unavailable);
    expect(vi.getTimerCount()).toBe(0);

    await expect(loadTelegramSdk()).rejects.toMatchObject(unavailable);
    // The click does not load the script again: only the next opening of the chat does.
    expect(telegramScripts()).toHaveLength(0);
  });
});

it("counts three seconds from the start of the load, not from the click", async () => {
  await withTelegramLoad(async ({ loadTelegramSdk, preloadTelegramSdk }) => {
    preloadTelegramSdk();
    await vi.advanceTimersByTimeAsync(2000);
    const settled = vi.fn();
    const waitForLogin = async () => {
      try {
        await loadTelegramSdk();
      } catch (error) {
        settled(error);
      }
    };
    const login = waitForLogin();
    await vi.advanceTimersByTimeAsync(999);
    expect(settled).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    await login;
    expect(settled).toHaveBeenCalledExactlyOnceWith(expect.objectContaining(unavailable));

    await expect(loadTelegramSdk()).rejects.toMatchObject(unavailable);
    expect(vi.getTimerCount()).toBe(0);
  });
});

it("finishes the wait when the script arrives within the three seconds", async () => {
  await withTelegramLoad(async ({ loadTelegramSdk, preloadTelegramSdk }) => {
    preloadTelegramSdk();
    await vi.advanceTimersByTimeAsync(1000);
    const login = loadTelegramSdk();
    installSdk(telegramScript());
    await expect(login).resolves.toBeUndefined();
    expect(vi.getTimerCount()).toBe(0);
    expect(loadTelegramSdk()).toBeNull();
  });
});

it("uses a script that arrives after the three seconds on the next click", async () => {
  await withTelegramLoad(async ({ loadTelegramSdk, preloadTelegramSdk }) => {
    preloadTelegramSdk();
    await vi.advanceTimersByTimeAsync(3000);
    await expect(loadTelegramSdk()).rejects.toMatchObject(unavailable);
    installSdk(telegramScript());
    expect(loadTelegramSdk()).toBeNull();
  });
});

it("loads again only when the chat reopens after a failure and accepts the first script late", async () => {
  await withTelegramLoad(async ({ loadTelegramSdk, preloadTelegramSdk }) => {
    preloadTelegramSdk();
    const first = telegramScript();
    preloadTelegramSdk();
    expect(telegramScript()).toBe(first);

    await vi.advanceTimersByTimeAsync(3000);
    preloadTelegramSdk();
    const second = telegramScript();
    expect(telegramScripts()).toHaveLength(1);
    expect(second?.src).not.toBe(first?.src);

    // A late error of the replaced script must not fail the new load.
    first?.dispatchEvent(new Event("error"));
    await vi.advanceTimersByTimeAsync(2999);
    expect(telegramScript()).toBe(second);
    const login = loadTelegramSdk();
    installSdk(first);
    await expect(login).resolves.toBeUndefined();
    expect(vi.getTimerCount()).toBe(0);
  });
});

it("cancels the login wait without stopping the shared load", async () => {
  await withTelegramLoad(async ({ loadTelegramSdk, preloadTelegramSdk }) => {
    preloadTelegramSdk();
    const script = telegramScript();
    const controller = new AbortController();
    const login = loadTelegramSdk(controller.signal);
    controller.abort();
    await expect(login).rejects.toMatchObject({ name: "TelegramLoginCancelled" });
    expect(telegramScript()).toBe(script);
    installSdk(script);
    await vi.advanceTimersByTimeAsync(0);
    expect(loadTelegramSdk()).toBeNull();
  });
});

it("mounts on warmup, keeps the background challenge hidden and reuses the same widget", async () => {
  vi.resetModules();
  const { warmupChatWidgets, requestTurnstileToken, cancelActiveTurnstile } = await import(
    "#web/api/chat/widgets.ts"
  );
  const render = vi.fn().mockReturnValue("widget");
  const reset = vi.fn();
  const remove = vi.fn();
  const fetchMock = vi.fn();
  vi.stubGlobal("turnstile", { render, reset, remove });
  vi.stubGlobal("fetch", fetchMock);
  const host = document.createElement("div");
  document.body.append(host);
  const hooks = {
    getContainer: () => host,
    onInteractiveOpen: vi.fn(),
    onInteractiveClose: vi.fn(),
  };
  try {
    warmupChatWidgets("key", hooks);
    warmupChatWidgets("key", hooks);
    const script = document.querySelector("#hse-turnstile-script");
    script?.dispatchEvent(new Event("load"));
    await vi.waitFor(() => {
      expect(render).toHaveBeenCalledOnce();
    });
    const options = render.mock.calls[0]?.[1] as {
      callback: (token: string) => void;
      "before-interactive-callback": () => void;
    };
    options["before-interactive-callback"]();
    expect(hooks.onInteractiveOpen).not.toHaveBeenCalled();
    cancelActiveTurnstile();
    options.callback("prepared");
    await expect(requestTurnstileToken("key", hooks, new AbortController().signal)).resolves.toBe(
      "prepared",
    );
    expect(reset).toHaveBeenCalledOnce();
    expect(remove).not.toHaveBeenCalled();
    expect(render).toHaveBeenCalledOnce();
    expect(fetchMock).not.toHaveBeenCalled();
  } finally {
    vi.unstubAllGlobals();
    host.remove();
    document.querySelector("#hse-turnstile-script")?.remove();
  }
});

it("replaces a disconnected host and targets the new provider's modal callbacks", async () => {
  vi.resetModules();
  const { warmupChatWidgets, requestTurnstileToken } = await import("#web/api/chat/widgets.ts");
  const render = vi.fn().mockReturnValueOnce("old-widget").mockReturnValueOnce("new-widget");
  const reset = vi.fn();
  const remove = vi.fn();
  vi.stubGlobal("turnstile", { render, reset, remove });
  const oldHost = document.createElement("div");
  const newHost = document.createElement("div");
  const oldHooks = {
    getContainer: () => oldHost,
    onInteractiveOpen: vi.fn(),
    onInteractiveClose: vi.fn(),
  };
  const newHooks = { ...oldHooks, getContainer: () => newHost, onInteractiveOpen: vi.fn() };
  document.body.append(oldHost);
  try {
    warmupChatWidgets("key", oldHooks);
    document.querySelector("#hse-turnstile-script")?.dispatchEvent(new Event("load"));
    await vi.waitFor(() => {
      expect(render).toHaveBeenCalledOnce();
    });
    oldHost.remove();
    document.body.append(newHost);
    warmupChatWidgets("key", newHooks);
    await vi.waitFor(() => {
      expect(render).toHaveBeenCalledTimes(2);
    });
    expect(remove).toHaveBeenCalledExactlyOnceWith("old-widget");
    const callbacks = render.mock.calls[1]?.[1] as {
      callback: (token: string) => void;
      "before-interactive-callback": () => void;
    };
    callbacks["before-interactive-callback"]();
    expect(newHooks.onInteractiveOpen).not.toHaveBeenCalled();
    const pending = requestTurnstileToken("key", newHooks, new AbortController().signal);
    await vi.waitFor(() => {
      expect(newHooks.onInteractiveOpen).toHaveBeenCalled();
    });
    expect(oldHooks.onInteractiveOpen).not.toHaveBeenCalled();
    expect(reset).not.toHaveBeenCalled();
    callbacks.callback("fresh");
    await expect(pending).resolves.toBe("fresh");
    expect(render).toHaveBeenCalledTimes(2);
  } finally {
    vi.unstubAllGlobals();
    oldHost.remove();
    newHost.remove();
    document.querySelector("#hse-turnstile-script")?.remove();
  }
});

it("gets the quota fingerprint with SDK monitoring disabled", async () => {
  await expect(getBrowserFingerprint()).resolves.toBe("fingerprint");
  expect(load).toHaveBeenCalledWith({ monitoring: false });
});

it.each([
  [false, TelegramLoginCancelled],
  [null, TelegramLoginCancelled],
  [{ error: "popup_closed" }, TelegramLoginCancelled],
  [{ error: "access_denied" }, TelegramLoginCancelled],
  [{ error: "malformed id_token" }, TelegramLoginError],
  [{}, TelegramLoginError],
])(
  "distinguishes popup dismissal from an invalid credential response",
  async (result, errorType) => {
    vi.stubGlobal("Telegram", {
      Login: {
        auth: (_opts: unknown, done: (value: unknown) => void) => {
          done(result);
        },
      },
    });
    try {
      await expect(openTelegramLoginPopup("123")).rejects.toBeInstanceOf(errorType);
    } finally {
      vi.unstubAllGlobals();
    }
  },
);

it("rejects subsequent attempts immediately after CSP blocks in-app login", async () => {
  const auth = vi.fn();
  vi.stubGlobal("Telegram", { Login: { auth } });
  try {
    const pending = openTelegramLoginPopup("123");
    document.dispatchEvent(
      Object.assign(new Event("securitypolicyviolation"), {
        disposition: "enforce",
        effectiveDirective: "connect-src",
        blockedURI: "https://oauth.telegram.org/inapp",
      }),
    );
    await expect(pending).rejects.toMatchObject({ reason: "blocked" });
    await expect(openTelegramLoginPopup("123")).rejects.toMatchObject({ reason: "blocked" });
    expect(auth).toHaveBeenCalledOnce();
  } finally {
    vi.unstubAllGlobals();
  }
});

it("closes an abandoned popup, but never the popup of a newer attempt", async () => {
  const close = vi.fn();
  vi.stubGlobal("Telegram", { Login: { auth: vi.fn(), close } });
  const [older, newer] = [new AbortController(), new AbortController()];
  try {
    const first = openTelegramLoginPopup("123", { signal: older.signal });
    const second = openTelegramLoginPopup("123", { signal: newer.signal });
    older.abort();
    await expect(first).rejects.toBeInstanceOf(TelegramLoginCancelled);
    expect(close).not.toHaveBeenCalled();
    newer.abort();
    await expect(second).rejects.toBeInstanceOf(TelegramLoginCancelled);
    expect(close).toHaveBeenCalledOnce();
  } finally {
    vi.unstubAllGlobals();
  }
});

it("times out when Telegram never calls back", async () => {
  vi.useFakeTimers();
  const close = vi.fn();
  vi.stubGlobal("Telegram", { Login: { auth: vi.fn(), close } });
  try {
    const pending = openTelegramLoginPopup("123");
    vi.advanceTimersByTime(180_000);
    await expect(pending).rejects.toMatchObject({ reason: "timeout" });
    expect(close).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
  } finally {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  }
});
