import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { TelegramCodeSubmitError } from "#web/api/chat/abort.ts";
import { fetchTelegramCodeBot, loginViaTelegramCode } from "#web/api/chat/client.ts";
import { readLoginKey, readStoredAuth } from "#web/api/chat/storage.ts";

import { seedChatAuth } from "../../support/chat-auth.ts";

beforeEach(() => {
  localStorage.clear();
  vi.stubEnv("VITE_CHAT_API_URL", "https://api.test");
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it("fetches bot username from availability endpoint and fails on 503", async () => {
  const fetchMock = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ botUsername: "hse_notes_bot" }))
    .mockResolvedValueOnce(
      Response.json({ code: "telegram_code_unavailable", message: "Недоступно" }, { status: 503 }),
    );
  vi.stubGlobal("fetch", fetchMock);

  await expect(fetchTelegramCodeBot()).resolves.toBe("hse_notes_bot");
  await expect(fetchTelegramCodeBot()).rejects.toThrow("503");
});

it("classifies 401 invalid_login_code and 429 login_code_rate_limited with Retry-After", async () => {
  seedChatAuth({ browserToken: "browser-1" });
  const fetchMock = vi
    .fn()
    .mockResolvedValueOnce(
      Response.json({ code: "invalid_login_code", message: "Неверный код" }, { status: 401 }),
    )
    .mockResolvedValueOnce(
      Response.json(
        { code: "login_code_rate_limited", message: "Лимит", retryAfterSec: 240 },
        { status: 429, headers: { "Retry-After": "240" } },
      ),
    );
  vi.stubGlobal("fetch", fetchMock);

  await expect(loginViaTelegramCode("111111", null)).rejects.toMatchObject({
    kind: "invalid",
  });
  const second = loginViaTelegramCode("222222", null);
  await expect(second).rejects.toBeInstanceOf(TelegramCodeSubmitError);
  await expect(second).rejects.toMatchObject({
    kind: "rate_limited",
    retryAfterSec: 240,
  });
});

it("does not overwrite a newer session created in another tab while code login is in flight", async () => {
  seedChatAuth({ browserToken: "browser-1", allowanceToken: "allow-1" });
  const expectedLogin = readLoginKey();
  const pending = Promise.withResolvers<Response>();
  vi.stubGlobal("fetch", vi.fn().mockReturnValueOnce(pending.promise));

  const attempt = loginViaTelegramCode("482915", expectedLogin);
  seedChatAuth({
    browserToken: "browser-1",
    sessionToken: "other-tab-session",
    tier: "extended",
    user: { id: 99, name: "Другой" },
  });
  pending.resolve(
    Response.json({
      browserToken: "browser-1",
      sessionToken: "stale-code-session",
      tier: "student",
      user: { id: 42, name: "Старый" },
    }),
  );

  await expect(attempt).rejects.toThrow("Chat session changed");
  expect(readStoredAuth().sessionToken).toBe("other-tab-session");
  expect(readStoredAuth().user).toEqual({ id: 99, name: "Другой" });
});

it("does not sign in after the dialog is closed while the answer is on its way", async () => {
  seedChatAuth({ browserToken: "browser-1" });
  const answered = Promise.withResolvers<undefined>();
  const cancelled = new AbortController();
  vi.stubGlobal(
    "fetch",
    vi.fn().mockImplementationOnce(async () => {
      await answered.promise;
      return Response.json({
        browserToken: "browser-1",
        sessionToken: "late-session",
        tier: "student",
        user: { id: 42, name: "Иван" },
      });
    }),
  );

  const attempt = loginViaTelegramCode("482915", null, cancelled.signal);
  cancelled.abort();
  answered.resolve(undefined);

  await expect(attempt).rejects.toThrow();
  expect(readStoredAuth().sessionToken).toBeNull();
});
