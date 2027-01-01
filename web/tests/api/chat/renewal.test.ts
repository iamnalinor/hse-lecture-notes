import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { ensureBrowserAllowance } from "#web/api/chat/access.ts";
import { ensureChatAllowance, fetchChatThread, loginViaTelegram } from "#web/api/chat/client.ts";
import { readStoredAuth, SESSION_EXPIRED_EVENT } from "#web/api/chat/storage.ts";
import { openTelegramLoginPopup, requestTurnstileToken } from "#web/api/chat/widgets.ts";

import { captureRejection } from "../../support/capture-rejection.ts";
import { seedChatAuth } from "../../support/chat-auth.ts";
import { sessionTokens } from "../../support/session-tokens.ts";

vi.mock("#web/api/chat/widgets.ts", () => ({
  getBrowserFingerprint: vi.fn().mockResolvedValue("fingerprint"),
  loadTelegramSdk: () => null,
  preloadTelegramSdk: () => undefined,
  requestTurnstileToken: vi.fn(),
  openTelegramLoginPopup: vi.fn(),
  subscribeTurnstileCancellation: () => vi.fn(),
}));

const hooks = {
  getContainer: () => null,
  onInteractiveOpen: vi.fn(),
  onInteractiveClose: vi.fn(),
};
const tokens = sessionTokens();
const user = { id: 1, name: "Albert" };
const account = { tier: "student", user, maxQuestionChars: 2700 };
const history = { thread: null, threads: [], requestedThreadMissing: false };
const proof = {
  browserToken: "browser-e2e",
  allowanceToken: "proof",
  allowanceExpiresAt: Date.now() + 1_800_000,
};
const request = vi.fn<typeof fetch>();
const expired = () => Response.json({ code: "session_expired" }, { status: 401 });

beforeEach(() => {
  seedChatAuth({ ...proof, user, sessionToken: tokens.original, tier: "default" });
  vi.stubGlobal("fetch", request);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
  localStorage.clear();
});

it("accepts the first renewal, keeps the history page and ignores a competing response", async () => {
  const slow = Promise.withResolvers<Response>();
  request
    .mockReturnValueOnce(slow.promise)
    .mockResolvedValueOnce(Response.json({ ...account, renewedSessionToken: tokens.renewed }));
  const loading = fetchChatThread();
  await expect(ensureChatAllowance(hooks)).resolves.toMatchObject(account);
  expect(readStoredAuth()).toMatchObject({ ...account, sessionToken: tokens.renewed });
  slow.resolve(Response.json({ ...history, renewedSessionToken: tokens.concurrent }));
  await expect(loading).resolves.toEqual(history);
  expect(request).toHaveBeenCalledTimes(2);
  expect(readStoredAuth()).toMatchObject({ ...proof, ...account, sessionToken: tokens.renewed });
});

it("keeps a pending send when the old account request expires after renewal", async () => {
  const slow = Promise.withResolvers<Response>();
  request
    .mockReturnValueOnce(slow.promise)
    .mockResolvedValueOnce(Response.json({ ...history, renewedSessionToken: tokens.renewed }));
  const listener = vi.fn();
  globalThis.addEventListener(SESSION_EXPIRED_EVENT, listener);
  try {
    const access = ensureChatAllowance(hooks);
    await vi.waitFor(() => {
      expect(request).toHaveBeenCalledOnce();
    });
    await fetchChatThread();
    slow.resolve(expired());
    await expect(access).resolves.toMatchObject({ user, ...proof });
    expect(listener).not.toHaveBeenCalled();
    expect(readStoredAuth().sessionToken).toBe(tokens.renewed);
  } finally {
    globalThis.removeEventListener(SESSION_EXPIRED_EVENT, listener);
  }
});

it("retries a history refusal once with the renewed credential", async () => {
  const slow = Promise.withResolvers<Response>();
  request.mockReturnValueOnce(slow.promise).mockResolvedValueOnce(Response.json(history));
  const result = fetchChatThread();
  seedChatAuth({ sessionToken: tokens.renewed });
  slow.resolve(expired());
  await expect(result).resolves.toMatchObject(history);
  expect(new Headers(request.mock.calls[1]?.[1]?.headers).get("X-Session-Token")).toBe(
    tokens.renewed,
  );
});

it.each([
  { sessionToken: null, user: null, tier: "guest" },
  { sessionToken: tokens.nextLogin, user, tier: "default" },
  { sessionToken: tokens.otherAccount, user: { id: 2, name: "Other" }, tier: "extended" },
] as const)("discards the previous login's response after switching to $tier", async (next) => {
  const slow = Promise.withResolvers<Response>();
  request.mockReturnValueOnce(slow.promise);
  const denied = captureRejection(ensureChatAllowance(hooks));
  await vi.waitFor(() => {
    expect(request).toHaveBeenCalledOnce();
  });
  seedChatAuth(next);
  const current = readStoredAuth();
  slow.resolve(Response.json({ ...account, renewedSessionToken: tokens.renewed }));
  expect((await denied).message).toContain("session changed");
  expect(readStoredAuth()).toEqual(current);
});

it.each([
  undefined,
  "broken",
  tokens.renewed.split(".").slice(0, 2).join("."),
  tokens.otherAccount,
  tokens.nextLogin,
])("keeps working with an absent or unrelated renewal (%#)", async (renewedSessionToken) => {
  request.mockResolvedValueOnce(Response.json({ ...account, renewedSessionToken }));
  await expect(ensureChatAllowance(hooks)).resolves.toMatchObject(account);
  expect(readStoredAuth().sessionToken).toBe(tokens.original);
});

it("continues the same browser check and sends the current token after it finishes", async () => {
  seedChatAuth({ allowanceToken: null, allowanceExpiresAt: 0 });
  const challenge = Promise.withResolvers<string>();
  vi.mocked(requestTurnstileToken).mockReturnValueOnce(challenge.promise);
  request.mockResolvedValueOnce(Response.json(proof)).mockResolvedValueOnce(Response.json(account));
  const pending = ensureChatAllowance(hooks);
  seedChatAuth({ sessionToken: tokens.renewed });
  const joined = ensureBrowserAllowance(hooks);
  challenge.resolve("proof");
  await expect(Promise.all([pending, joined])).resolves.toMatchObject([account, proof]);
  expect(requestTurnstileToken).toHaveBeenCalledOnce();
  expect(new Headers(request.mock.calls[1]?.[1]?.headers).get("X-Session-Token")).toBe(
    tokens.renewed,
  );
});

it("finishes a Telegram login that was already open when another tab renewed", async () => {
  const popup = Promise.withResolvers<string>();
  vi.mocked(openTelegramLoginPopup).mockReturnValueOnce(popup.promise);
  request.mockResolvedValueOnce(
    Response.json({ ...proof, ...account, sessionToken: tokens.nextLogin }),
  );
  const login = loginViaTelegram(hooks);
  seedChatAuth({ sessionToken: tokens.renewed });
  popup.resolve("telegram");
  await expect(login).resolves.toMatchObject({ user });
  expect(readStoredAuth().sessionToken).toBe(tokens.nextLogin);
});
