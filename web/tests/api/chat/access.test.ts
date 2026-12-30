import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { ensureBrowserAllowance } from "#web/api/chat/access.ts";
import { BrowserVerificationError } from "#web/api/chat/allowance-rate-limit.ts";
import {
  ensureChatAllowance,
  fetchChatRunStatus,
  fetchChatThread,
  loginViaTelegram,
} from "#web/api/chat/client.ts";
import { apiJson } from "#web/api/chat/http.ts";
import {
  readStoredAuth,
  readStoredDegraded,
  saveDegraded,
  storeQuestionLimit,
} from "#web/api/chat/storage.ts";
import {
  getBrowserFingerprint,
  openTelegramLoginPopup,
  requestTurnstileToken,
  subscribeTurnstileCancellation,
} from "#web/api/chat/widgets.ts";

import { captureRejection } from "../../support/capture-rejection.ts";
import { seedChatAuth } from "../../support/chat-auth.ts";

vi.mock("#web/api/chat/widgets.ts", () => ({
  getBrowserFingerprint: vi.fn(),
  loadTelegramSdk: () => null,
  preloadTelegramSdk: () => undefined,
  requestTurnstileToken: vi.fn(),
  openTelegramLoginPopup: vi.fn(),
  subscribeTurnstileCancellation: vi.fn(),
}));

const hooks = {
  getContainer: () => document.body,
  onInteractiveOpen: vi.fn(),
  onInteractiveClose: vi.fn(),
};
const response = () => ({
  allowanceExpiresAt: Date.now() + 1_800_000,
  allowanceToken: "allowance",
  browserToken: "browser",
});
const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => {
  vi.resetAllMocks();
  localStorage.clear();
  vi.stubEnv("VITE_CHAT_API_URL", "https://api.test");
  vi.stubEnv("VITE_TURNSTILE_SITE_KEY", "key");
  vi.stubGlobal("fetch", fetchMock);
  vi.mocked(getBrowserFingerprint).mockResolvedValue("fingerprint");
  vi.mocked(requestTurnstileToken).mockResolvedValue("turnstile");
  vi.mocked(subscribeTurnstileCancellation).mockReturnValue(vi.fn());
  fetchMock.mockImplementation(() => Promise.resolve(Response.json(response())));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

it("coalesces parallel callers and posts the prepared token with credentials for the relay cookie", async () => {
  const [first, second] = await Promise.all([
    ensureBrowserAllowance(hooks),
    ensureBrowserAllowance(hooks),
  ]);
  expect(first).toEqual(second);
  expect(requestTurnstileToken).toHaveBeenCalledOnce();
  // The response plants the first-party cookie the eJudge relay reads: the browser has to keep it.
  expect(fetchMock).toHaveBeenCalledExactlyOnceWith(
    "https://api.test/v1/allowance",
    expect.objectContaining({
      credentials: "include",
      body: JSON.stringify({
        browserOnly: true,
        fingerprint: "fingerprint",
        turnstileToken: "turnstile",
      }),
    }),
  );
  expect(readStoredAuth().browserToken).toBe("browser");
});

it("keeps the last chat state when an older worker includes quota fields in a fresh allowance", async () => {
  const degraded = { active: true, restoresAt: Date.now() + 120_000 };
  saveDegraded(degraded);
  const issued = response();
  fetchMock.mockResolvedValueOnce(
    Response.json({
      ...issued,
      user: null,
      tier: "guest",
      maxQuestionChars: 2500,
      block: { code: "tier_quota_exceeded" },
      degraded: { active: false },
    }),
  );

  await expect(ensureBrowserAllowance(hooks)).resolves.toEqual(issued);
  expect(readStoredDegraded()).toEqual(degraded);
});

it("skips browser verification and its UI state while allowance is valid", async () => {
  seedChatAuth({ browserToken: "browser" });
  seedChatAuth({ allowanceToken: "cached", allowanceExpiresAt: Date.now() + 120_000 });
  const onChecking = vi.fn();
  await expect(ensureBrowserAllowance(hooks, { onChecking })).resolves.toMatchObject({
    allowanceToken: "cached",
  });
  expect(onChecking).not.toHaveBeenCalled();
  expect(requestTurnstileToken).not.toHaveBeenCalled();
  expect(fetchMock).not.toHaveBeenCalled();
});

it("rechecks localStorage after acquiring the Web Lock", async () => {
  const acquired = Promise.withResolvers<undefined>();
  const request = vi.fn(async (_name: string, _options: unknown, work: () => Promise<unknown>) => {
    await acquired.promise;
    return await work();
  });
  Object.defineProperty(navigator, "locks", { configurable: true, value: { request } });
  try {
    const pending = ensureBrowserAllowance(hooks);
    seedChatAuth({ browserToken: "other-tab" });
    seedChatAuth({ allowanceToken: "shared", allowanceExpiresAt: Date.now() + 120_000 });
    acquired.resolve(undefined);
    await expect(pending).resolves.toMatchObject({ allowanceToken: "shared" });
    expect(requestTurnstileToken).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  } finally {
    Reflect.deleteProperty(navigator, "locks");
  }
});

it("aborts one consumer without cancelling another consumer of the same request", async () => {
  const token = Promise.withResolvers<string>();
  vi.mocked(requestTurnstileToken).mockReturnValue(token.promise);
  const controller = new AbortController();
  const first = ensureBrowserAllowance(hooks, { signal: controller.signal });
  const second = ensureBrowserAllowance(hooks);
  const rejected = captureRejection(first);
  controller.abort(new Error("stopped"));
  expect((await rejected).message).toContain("stopped");
  expect(vi.mocked(requestTurnstileToken).mock.calls[0]?.[2].aborted).toBe(false);
  token.resolve("ready");
  await expect(second).resolves.toMatchObject({ allowanceToken: "allowance" });
  expect(fetchMock).toHaveBeenCalledOnce();
});

it("bounds a stalled verification and allows a later retry", async () => {
  vi.useFakeTimers();
  vi.mocked(requestTurnstileToken).mockReturnValueOnce(new Promise(() => undefined));
  const pending = ensureBrowserAllowance(hooks);
  const rejected = captureRejection(pending);
  await vi.advanceTimersByTimeAsync(120_000);
  expect((await rejected).message).toContain("timed out");
  expect(fetchMock).not.toHaveBeenCalled();
  await expect(ensureBrowserAllowance(hooks)).resolves.toMatchObject({
    allowanceToken: "allowance",
  });
});

it("releases the Web Lock when fingerprinting stalls after a token is ready", async () => {
  vi.useFakeTimers();
  vi.mocked(getBrowserFingerprint).mockReturnValueOnce(new Promise(() => undefined));
  const locked = new Set<string>();
  const request = vi.fn(async (name: string, _options: unknown, work: () => Promise<unknown>) => {
    expect(locked.has(name)).toBe(false);
    locked.add(name);
    try {
      return await work();
    } finally {
      locked.delete(name);
    }
  });
  Object.defineProperty(navigator, "locks", { configurable: true, value: { request } });
  try {
    const rejected = captureRejection(ensureBrowserAllowance(hooks));
    await vi.advanceTimersByTimeAsync(120_000);
    expect((await rejected).message).toContain("timed out");
    expect(locked.size).toBe(0);
    expect(fetchMock).not.toHaveBeenCalled();
    await expect(ensureBrowserAllowance(hooks)).resolves.toMatchObject({
      allowanceToken: "allowance",
    });
    expect(
      request.mock.calls.filter(([name]) => name === "hse-chat-browser-token-init"),
    ).toHaveLength(2);
  } finally {
    Reflect.deleteProperty(navigator, "locks");
  }
});

it("cancels a pending action before the widget SDK has loaded", async () => {
  vi.mocked(requestTurnstileToken).mockReturnValueOnce(new Promise(() => undefined));
  const pending = ensureBrowserAllowance(hooks);
  const rejected = captureRejection(pending);
  vi.mocked(subscribeTurnstileCancellation).mock.calls[0]?.[0]();
  expect((await rejected).message).toContain("Turnstile cancelled");
  expect(fetchMock).not.toHaveBeenCalled();
});

it("does not save a late response from a different session", async () => {
  const result = Promise.withResolvers<Response>();
  fetchMock.mockReturnValueOnce(result.promise);
  const pending = ensureBrowserAllowance(hooks);
  await vi.waitFor(() => {
    expect(fetchMock).toHaveBeenCalledOnce();
  });
  seedChatAuth({ sessionToken: "new-session", tier: "student", user: { id: 1, name: "User" } });
  const rejected = captureRejection(pending);
  result.resolve(Response.json(response()));
  expect((await rejected).message).toContain("session changed");
  expect(readStoredAuth().allowanceToken).toBeNull();
});

it("exposes an HTTP failure and releases the shared request for retry", async () => {
  fetchMock.mockResolvedValueOnce(Response.json({}, { status: 403 }));
  await expect(ensureBrowserAllowance(hooks)).rejects.toThrow("HTTP 403");
  await expect(ensureBrowserAllowance(hooks)).resolves.toMatchObject({
    allowanceToken: "allowance",
  });
});

it("keeps the first browser allowance when Telegram confirms the same browser", async () => {
  vi.mocked(openTelegramLoginPopup).mockResolvedValue("telegram-id-token");
  const verification = Promise.withResolvers<string>();
  vi.mocked(requestTurnstileToken).mockReturnValueOnce(verification.promise);
  fetchMock.mockImplementation((input) => {
    const path = input instanceof Request ? input.url : input.toString();
    if (path.endsWith("/v1/auth/telegram")) {
      return Promise.resolve(
        Response.json({
          browserToken: "browser",
          sessionToken: "session",
          tier: "student",
          user: { id: 1, name: "User" },
        }),
      );
    }
    const isLoggedIn = readStoredAuth().sessionToken !== null;
    return Promise.resolve(
      Response.json({
        ...response(),
        tier: isLoggedIn ? "student" : "guest",
        user: isLoggedIn ? { id: 1, name: "User" } : null,
      }),
    );
  });
  const login = loginViaTelegram(hooks);
  expect(openTelegramLoginPopup).toHaveBeenCalledOnce();
  await vi.waitFor(() => {
    expect(requestTurnstileToken).toHaveBeenCalledOnce();
  });
  expect(fetchMock).not.toHaveBeenCalled();
  verification.resolve("first");
  await expect(login).resolves.toMatchObject({
    tier: "student",
    user: { id: 1 },
  });
  await ensureBrowserAllowance(hooks);
  expect(readStoredAuth()).toMatchObject({
    allowanceToken: "allowance",
    tier: "student",
    user: { id: 1 },
  });
  expect(readStoredAuth().sessionToken).toBe("session");
  expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
    "https://api.test/v1/allowance",
    "https://api.test/v1/auth/telegram",
  ]);
  expect(requestTurnstileToken).toHaveBeenCalledOnce();
});

it("discards the previous allowance if Telegram returns a different browser", async () => {
  seedChatAuth({
    browserToken: "old-browser",
    allowanceToken: "old-allowance",
    allowanceExpiresAt: Date.now() + 120_000,
  });
  vi.mocked(openTelegramLoginPopup).mockResolvedValue("telegram-id-token");
  fetchMock.mockResolvedValueOnce(
    Response.json({
      browserToken: "browser",
      sessionToken: "session",
      tier: "default",
      user: { id: 1, name: "User" },
    }),
  );

  await loginViaTelegram(hooks);
  expect(readStoredAuth()).toMatchObject({
    browserToken: "browser",
    allowanceToken: null,
    allowanceExpiresAt: 0,
  });
});

const rateLimitBody = {
  code: "rate_limited",
  message: "Слишком много запросов с этого адреса за минуту.",
};
const rateLimited = (retryAfter: null | number) =>
  retryAfter === null
    ? new Response("{}", { status: 429 })
    : Response.json(
        { ...rateLimitBody, retryAfterSec: retryAfter },
        { status: 429, headers: { "Retry-After": String(retryAfter) } },
      );

/** The same refusal without a readable `Retry-After`: a browser hides it unless the server exposes it. */
const rateLimitedBodyOnly = (retryAfterSec: unknown): Response =>
  Response.json({ ...rateLimitBody, retryAfterSec }, { status: 429 });

/**
A fake clock set far in the past, one day later for each test: a wait a test leaves behind is over
by the time the next test starts, whether on a fake or on the real clock.
*/
const nextFakeDay = () => {
  let day = Date.UTC(2020, 0, 1);
  return (): number => {
    day += 86_400_000;
    return day;
  };
};
const fakeDay = nextFakeDay();
const pastClock = () => {
  vi.useFakeTimers({ now: fakeDay() });
};

it("explains a rate limit with the server's reason and the time to wait", async () => {
  pastClock();
  try {
    fetchMock.mockResolvedValueOnce(rateLimited(60));
    const error = await captureRejection(ensureBrowserAllowance(hooks));
    expect(error.message).toBe(
      "Слишком много запросов с этого адреса за минуту. Повтори через 60 с.",
    );
    expect(readStoredAuth().allowanceToken).toBeNull();
  } finally {
    vi.useRealTimers();
  }
});

it("does not ask or run Turnstile again before Retry-After has passed, then recovers", async () => {
  pastClock();
  try {
    fetchMock.mockResolvedValueOnce(rateLimited(60));
    await expect(ensureBrowserAllowance(hooks)).rejects.toThrow("Повтори через 60 с");
    await vi.advanceTimersByTimeAsync(20_000);
    await expect(ensureBrowserAllowance(hooks)).rejects.toThrow("Повтори через 40 с");
    expect(requestTurnstileToken).toHaveBeenCalledOnce();
    expect(fetchMock).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(40_000);
    await expect(ensureBrowserAllowance(hooks)).resolves.toMatchObject({
      allowanceToken: "allowance",
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  } finally {
    vi.useRealTimers();
  }
});

// The browser itself cannot read an unexposed `Retry-After` (e2e/chat.spec.ts); here the header is simply absent.
it("reads the wait from the body when Retry-After is not readable", async () => {
  pastClock();
  try {
    fetchMock.mockResolvedValueOnce(rateLimitedBodyOnly(60));
    await expect(ensureBrowserAllowance(hooks)).rejects.toThrow("Повтори через 60 с");
    await vi.advanceTimersByTimeAsync(20_000);
    await expect(ensureBrowserAllowance(hooks)).rejects.toThrow("Повтори через 40 с");
    expect(requestTurnstileToken).toHaveBeenCalledOnce();
    expect(fetchMock).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(40_000);
    await expect(ensureBrowserAllowance(hooks)).resolves.toMatchObject({
      allowanceToken: "allowance",
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  } finally {
    vi.useRealTimers();
  }
});

it.each([
  ["beyond the Date range", "9007199254740991", Date.UTC(2020, 0, 1)],
  ["longer than a browser timer can represent", "2147484", Date.UTC(2020, 0, 1)],
  ["ending outside the Date range", "120", 8_639_999_999_900_000],
])("reads the wait from the body when Retry-After is %s", async (_reason, header, now) => {
  vi.useFakeTimers({ now });
  const refusal = rateLimitedBodyOnly(60);
  refusal.headers.set("Retry-After", header);
  fetchMock.mockResolvedValueOnce(refusal);
  await expect(apiJson("/v1/allowance", { method: "POST" })).resolves.toMatchObject({
    retryAfterSec: 60,
  });
});

it("prefers the Retry-After header over the body when both are readable", async () => {
  pastClock();
  try {
    fetchMock.mockResolvedValueOnce(
      Response.json(
        { ...rateLimitBody, retryAfterSec: 60 },
        { status: 429, headers: { "Retry-After": "30" } },
      ),
    );
    await expect(ensureBrowserAllowance(hooks)).rejects.toThrow("Повтори через 30 с");
  } finally {
    vi.useRealTimers();
  }
});

it.each([0, -5, 1.5, "60", null])(
  "names a rate limit without a usable wait when the body's retryAfterSec is %j, and asks again right away",
  async (retryAfterSec) => {
    fetchMock.mockResolvedValueOnce(rateLimitedBodyOnly(retryAfterSec));
    // The server's reason, and no wait to remember.
    await expect(ensureBrowserAllowance(hooks)).rejects.toThrow(
      /^Слишком много запросов с этого адреса за минуту\.$/u,
    );
    await expect(ensureBrowserAllowance(hooks)).resolves.toMatchObject({
      allowanceToken: "allowance",
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  },
);

const UNUSABLE_WAITS = [
  ["zero", "0"],
  ["overlong", "9".repeat(400)],
] as const;

it.each(UNUSABLE_WAITS)(
  "treats a Retry-After of %s as no wait and asks again right away",
  async (_name, header) => {
    fetchMock.mockResolvedValueOnce(
      new Response("{}", { status: 429, headers: { "Retry-After": header } }),
    );
    // A number a page cannot count down to must not become a cooldown that never ends.
    await expect(ensureBrowserAllowance(hooks)).rejects.toThrow(
      /^Сервер ответил ошибкой \(HTTP 429\)$/u,
    );
    await expect(ensureBrowserAllowance(hooks)).resolves.toMatchObject({
      allowanceToken: "allowance",
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  },
);

it("names a rate limit without Retry-After by its status and asks again right away", async () => {
  fetchMock.mockResolvedValueOnce(rateLimited(null));
  await expect(ensureBrowserAllowance(hooks)).rejects.toThrow("Сервер ответил ошибкой (HTTP 429)");
  await expect(ensureBrowserAllowance(hooks)).resolves.toMatchObject({
    allowanceToken: "allowance",
  });
  expect(fetchMock).toHaveBeenCalledTimes(2);
});

it("keeps using a cached allowance during the wait after a rate limit", async () => {
  pastClock();
  try {
    fetchMock.mockResolvedValueOnce(rateLimited(60));
    await expect(ensureBrowserAllowance(hooks)).rejects.toThrow("Повтори через 60 с");
    seedChatAuth({
      allowanceToken: "cached",
      allowanceExpiresAt: Date.now() + 120_000,
      browserToken: "browser",
    });
    await expect(ensureBrowserAllowance(hooks)).resolves.toMatchObject({
      allowanceToken: "cached",
    });
    await expect(ensureBrowserAllowance(hooks, { refreshFor: "cached" })).rejects.toThrow(
      "Повтори через 60 с",
    );
    expect(requestTurnstileToken).toHaveBeenCalledOnce();
    expect(fetchMock).toHaveBeenCalledOnce();
  } finally {
    vi.useRealTimers();
  }
});

it("shares a conditional refresh, preserves newer tokens and limits challenges for blocked cookies", async () => {
  seedChatAuth({
    browserToken: "browser",
    allowanceToken: "cached",
    allowanceExpiresAt: Date.now() + 120_000,
  });
  const options = { refreshFor: "cached" };
  const [first, second] = await Promise.all([
    ensureBrowserAllowance(hooks, options),
    ensureBrowserAllowance(hooks, options),
  ]);
  expect(first).toEqual(second);
  expect(first.allowanceToken).toBe("allowance");
  await expect(ensureBrowserAllowance(hooks, options)).resolves.toMatchObject({
    allowanceToken: "allowance",
  });
  await expect(ensureBrowserAllowance(hooks, { refreshFor: "allowance" })).rejects.toThrow(
    "Relay cookie unavailable",
  );
  expect(requestTurnstileToken).toHaveBeenCalledOnce();
  expect(fetchMock).toHaveBeenCalledOnce();
});

it("tells how long to wait when the login exchange is rate limited", async () => {
  vi.mocked(openTelegramLoginPopup).mockResolvedValue("signed");
  // A stored browser token keeps the login from needing an allowance of its own.
  seedChatAuth({ browserToken: "browser" });
  fetchMock.mockResolvedValueOnce(rateLimited(30));
  await expect(loginViaTelegram(hooks)).rejects.toThrow(
    "Слишком много запросов с этого адреса за минуту. Повтори через 30 с.",
  );
});

it("keeps history requests free of cookies", async () => {
  seedChatAuth({ browserToken: "existing-browser", sessionToken: "existing-session" });
  fetchMock.mockResolvedValueOnce(
    Response.json({ thread: null, threads: [], requestedThreadMissing: false }),
  );
  await fetchChatThread();
  expect(fetchMock).toHaveBeenCalledExactlyOnceWith(
    "https://api.test/v1/thread?",
    expect.objectContaining({ credentials: "omit" }),
  );
});

it("shows the server's explanation, code and detail instead of a bare status (D1 limit, 25.11.2026)", async () => {
  fetchMock.mockResolvedValueOnce(
    Response.json(
      {
        code: "storage_quota_exceeded",
        detail: "D1_ERROR: daily row read limit",
        message: "Хранилище сайта исчерпало дневной лимит Cloudflare D1.",
      },
      { status: 503 },
    ),
  );
  const error = await captureRejection(ensureBrowserAllowance(hooks));
  expect(error.message).toBe(
    "Хранилище сайта исчерпало дневной лимит Cloudflare D1. (storage_quota_exceeded, HTTP 503: D1_ERROR: daily row read limit)",
  );
});

it("keeps the previous account while Telegram is open and when login is cancelled", async () => {
  seedChatAuth({ browserToken: "browser" });
  seedChatAuth({ sessionToken: "old", tier: "student", user: { id: 1, name: "Old" } });
  const popup = Promise.withResolvers<string>();
  vi.mocked(openTelegramLoginPopup).mockReturnValueOnce(popup.promise);
  const login = loginViaTelegram(hooks);
  expect(openTelegramLoginPopup).toHaveBeenCalledOnce();
  expect(fetchMock).not.toHaveBeenCalled();
  popup.reject(new Error("cancelled"));
  await expect(login).rejects.toThrow("cancelled");
  expect(readStoredAuth().sessionToken).toBe("old");
  expect(fetchMock).not.toHaveBeenCalled();
});

it("finishes a login whose popup is open after the wait signal is aborted", async () => {
  seedChatAuth({ browserToken: "browser" });
  const popup = Promise.withResolvers<string>();
  vi.mocked(openTelegramLoginPopup).mockReturnValueOnce(popup.promise);
  fetchMock.mockResolvedValueOnce(Response.json(replacement));
  const wait = new AbortController();
  const login = loginViaTelegram(hooks, wait.signal);
  expect(openTelegramLoginPopup).toHaveBeenCalledOnce();
  wait.abort();
  popup.resolve("signed");
  await expect(login).resolves.toMatchObject({ user: replacement.user });
  expect(readStoredAuth().sessionToken).toBe(replacement.sessionToken);
});

it("abandons the open popup when browser verification fails", async () => {
  vi.mocked(openTelegramLoginPopup).mockReturnValueOnce(Promise.withResolvers<string>().promise);
  vi.mocked(requestTurnstileToken).mockRejectedValueOnce(new Error("refused"));
  await expect(loginViaTelegram(hooks)).rejects.toBeInstanceOf(BrowserVerificationError);
  const options = vi.mocked(openTelegramLoginPopup).mock.lastCall?.[1];
  expect(options?.signal?.aborted).toBe(true);
});

const previousAccount = () => {
  seedChatAuth({
    browserToken: "browser",
    sessionToken: "old",
    tier: "student",
    user: { id: 1, name: "Old" },
    allowanceToken: "old-allowance",
    allowanceExpiresAt: Date.now() + 120_000,
  });
  return readStoredAuth();
};

const replacement = {
  browserToken: "new-browser",
  sessionToken: "new",
  tier: "extended",
  user: { id: 2, name: "New" },
};

it("keeps the old credentials until Telegram exchange succeeds, then replaces the whole account", async () => {
  const previous = previousAccount();
  vi.mocked(openTelegramLoginPopup).mockResolvedValue("signed");
  const exchange = Promise.withResolvers<Response>();
  fetchMock.mockReturnValueOnce(exchange.promise);
  const login = loginViaTelegram(hooks);
  expect(openTelegramLoginPopup).toHaveBeenCalledOnce();
  await vi.waitFor(() => {
    expect(fetchMock).toHaveBeenCalledExactlyOnceWith(
      "https://api.test/v1/auth/telegram",
      expect.anything(),
    );
  });
  const headers = new Headers(fetchMock.mock.calls[0]?.[1]?.headers);
  expect(headers.get("X-Browser-Token")).toBe("browser");
  expect(headers.has("X-Session-Token")).toBe(false);
  expect(readStoredAuth()).toEqual(previous);
  exchange.resolve(Response.json(replacement));
  await login;
  expect(readStoredAuth()).toEqual({ ...replacement, allowanceToken: null, allowanceExpiresAt: 0 });
  expect(fetchMock).toHaveBeenCalledOnce();
});

it.each([401, 503, 200])(
  "preserves the previous session and cached allowance on an invalid exchange (%i)",
  async (status) => {
    const previous = previousAccount();
    vi.mocked(openTelegramLoginPopup).mockResolvedValue("signed");
    fetchMock.mockImplementation(() => Promise.resolve(Response.json({}, { status })));
    await expect(loginViaTelegram(hooks)).rejects.toThrow();
    expect(readStoredAuth()).toEqual(previous);
  },
);

it("ignores a late exchange after another tab has selected an account", async () => {
  previousAccount();
  vi.mocked(openTelegramLoginPopup).mockResolvedValue("signed");
  const pending = Promise.withResolvers<Response>();
  fetchMock.mockReturnValueOnce(pending.promise);
  const login = loginViaTelegram(hooks);
  await vi.waitFor(() => {
    expect(fetchMock).toHaveBeenCalledOnce();
  });
  seedChatAuth({ sessionToken: "other", tier: "extended", user: { id: 4, name: "Other tab" } });
  const other = readStoredAuth();
  pending.resolve(Response.json(replacement));
  await expect(login).rejects.toThrow("session changed");
  expect(readStoredAuth()).toEqual(other);
});

it("serializes guest login exchanges so both tabs keep the account that claimed guest history", async () => {
  seedChatAuth({ browserToken: "browser" });
  const queues = new Map<string, Promise<undefined>>();
  const request = async (name: string, _options: unknown, work: () => Promise<unknown>) => {
    const previous = queues.get(name);
    const done = Promise.withResolvers<undefined>();
    queues.set(name, done.promise);
    await previous;
    try {
      return await work();
    } finally {
      done.resolve(undefined);
    }
  };
  Object.defineProperty(navigator, "locks", { configurable: true, value: { request } });
  try {
    vi.mocked(openTelegramLoginPopup)
      .mockResolvedValueOnce("first")
      .mockResolvedValueOnce("second");
    const exchange = Promise.withResolvers<Response>();
    fetchMock.mockReturnValueOnce(exchange.promise);
    const first = loginViaTelegram(hooks);
    const second = captureRejection(loginViaTelegram(hooks));
    expect(openTelegramLoginPopup).toHaveBeenCalledTimes(2);
    await vi.waitFor(() => {
      expect(fetchMock).toHaveBeenCalledOnce();
    });
    exchange.resolve(Response.json(replacement));
    await first;
    expect((await second).message).toContain("session changed");
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(readStoredAuth().user).toEqual(replacement.user);
  } finally {
    Reflect.deleteProperty(navigator, "locks");
  }
});

it("drops an expired account only on an explicit refusal and keeps the browser proof", async () => {
  seedChatAuth({
    browserToken: "browser",
    sessionToken: "expired",
    user: { id: 12, name: "Expired" },
    tier: "extended",
  });
  fetchMock
    .mockResolvedValueOnce(Response.json(response()))
    .mockResolvedValueOnce(Response.json({ code: "session_expired" }, { status: 401 }));
  await ensureBrowserAllowance(hooks);
  expect(readStoredAuth().sessionToken).toBe("expired");
  await expect(ensureChatAllowance(hooks)).rejects.toThrow("session changed");
  expect(readStoredAuth()).toMatchObject({
    browserToken: "browser",
    sessionToken: null,
    user: null,
    tier: "guest",
  });
  await expect(ensureBrowserAllowance(hooks)).resolves.toMatchObject({
    allowanceToken: "allowance",
  });
  expect(fetchMock).toHaveBeenCalledTimes(2);
  expect(requestTurnstileToken).toHaveBeenCalledOnce();
});

it("retains the active question limit on cached allowances", async () => {
  fetchMock
    .mockResolvedValueOnce(Response.json(response()))
    .mockResolvedValueOnce(Response.json({ tier: "guest", user: null, maxQuestionChars: 3650 }));
  await ensureChatAllowance(hooks);
  expect(await ensureChatAllowance(hooks)).toMatchObject({ maxQuestionChars: 3650 });
  expect(fetchMock).toHaveBeenCalledTimes(2);
});

it.each([() => Response.json({}), () => new Response("<html></html>")])(
  "preserves the current session on a malformed successful allowance response",
  async (response) => {
    seedChatAuth({ browserToken: "existing-browser", sessionToken: "existing-session" });
    const saved = readStoredAuth();
    fetchMock.mockResolvedValueOnce(response());
    await expect(ensureBrowserAllowance(hooks)).rejects.toThrow();
    expect(readStoredAuth()).toEqual(saved);
  },
);

it("fails on a malformed history and treats a mismatched run status as unavailable", async () => {
  seedChatAuth({ browserToken: "existing-browser" });
  fetchMock.mockResolvedValueOnce(Response.json({ thread: { messages: "broken" } }));
  await expect(fetchChatThread("t")).rejects.toThrow("Invalid input");
  fetchMock.mockResolvedValueOnce(
    Response.json({
      runId: "different",
      threadId: "t",
      status: "done",
      expiresAt: 123,
      assistantMessageId: "a",
    }),
  );
  await expect(fetchChatRunStatus("r")).resolves.toBeNull();
});

it.each([401, 403, 404])(
  "requests a history refresh after permanent run status %s",
  async (status) => {
    seedChatAuth({ browserToken: "existing-browser" });
    fetchMock.mockResolvedValueOnce(Response.json({}, { status }));
    await expect(fetchChatRunStatus("r")).resolves.toBe("refresh-history");
  },
);

it("shares one challenge between relay and guest chat and keeps a correction from admission", async () => {
  const issued = {
    browserToken: "browser",
    allowanceToken: "shared",
    allowanceExpiresAt: Date.now() + 1_800_000,
  };
  fetchMock
    .mockResolvedValueOnce(Response.json(issued))
    .mockResolvedValueOnce(Response.json({ user: null, tier: "guest", maxQuestionChars: 3600 }));
  await ensureBrowserAllowance(hooks);
  expect(fetchMock).toHaveBeenCalledOnce();
  expect(await ensureChatAllowance(hooks)).toMatchObject({
    ...issued,
    tier: "guest",
    maxQuestionChars: 3600,
  });
  await storeQuestionLimit(1200);
  expect(await ensureChatAllowance(hooks)).toMatchObject({ maxQuestionChars: 1200 });
  expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
    "https://api.test/v1/allowance",
    "https://api.test/v1/account",
  ]);
  expect(requestTurnstileToken).toHaveBeenCalledOnce();
});

it("does not apply a late account read after a new session takes over", async () => {
  previousAccount();
  const pending = Promise.withResolvers<Response>();
  fetchMock.mockReturnValueOnce(pending.promise);
  const result = captureRejection(ensureChatAllowance(hooks));
  await vi.waitFor(() => {
    expect(fetchMock).toHaveBeenCalledOnce();
  });
  seedChatAuth({ sessionToken: "new", tier: "default", user: { id: 2, name: "New" } });
  pending.resolve(
    Response.json({ user: { id: 1, name: "Old" }, tier: "extended", maxQuestionChars: 4200 }),
  );
  expect((await result).message).toContain("session changed");
  expect(readStoredAuth()).toMatchObject({ tier: "default", user: { id: 2 } });
});

it.each([404, 429, 503, 401, 0])(
  "keeps a sign-in after account lookup failure %i even with an older Worker",
  async (status) => {
    previousAccount();
    seedChatAuth({ allowanceExpiresAt: 0 });
    fetchMock.mockResolvedValueOnce(
      Response.json({ ...response(), tier: "guest", user: null, maxQuestionChars: 3500 }),
    );
    if (status === 0) {
      fetchMock.mockRejectedValueOnce(new Error("offline"));
    } else {
      fetchMock.mockResolvedValueOnce(
        Response.json(
          { code: status === 401 ? "allowance_expired" : "session_expired" },
          { status },
        ),
      );
    }
    expect(await ensureChatAllowance(hooks)).toMatchObject({
      user: { id: 1 },
      tier: "student",
      maxQuestionChars: 2000,
    });
    expect(readStoredAuth().sessionToken).toBe("old");
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(requestTurnstileToken).toHaveBeenCalledOnce();
  },
);
