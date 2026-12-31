import { act } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import {
  TelegramCodeSubmitError,
  TelegramLoginCancelled,
  TelegramLoginError,
} from "#web/api/chat/abort.ts";
import {
  ensureChatAllowance,
  fetchTelegramCodeBot,
  loginViaTelegram,
  loginViaTelegramCode,
} from "#web/api/chat/client.ts";
import { readStoredAuth } from "#web/api/chat/storage.ts";
import { openChatMessageStream } from "#web/api/chat/stream.ts";

import { seedChatAuth } from "../../../support/chat-auth.ts";

const { allowance, mockLogin, mount, refuseLatestSend } = await vi.hoisted(
  async () => await import("../../../support/chat-session.tsx"),
);

const BOT = { kind: "ready", username: "hse_notes_bot" };

const openChat = async () => {
  const chat = mount();
  await act(async () => {
    chat.current.toggle();
    await Promise.resolve();
  });
  return chat;
};

it("opens Telegram popup directly when SDK is ready and never fetches bot availability", async () => {
  const chat = await openChat();
  const signedIn = { ...allowance, tier: "student" as const, user: { id: 1, name: "Алиса" } };
  mockLogin(signedIn);
  vi.mocked(ensureChatAllowance).mockResolvedValue(signedIn);

  await act(() => chat.current.login());

  expect(loginViaTelegram).toHaveBeenCalledOnce();
  expect(fetchTelegramCodeBot).not.toHaveBeenCalled();
  expect(chat.current.codeLogin).toBeNull();
  expect(chat.current.user).toEqual(signedIn.user);
});

it.each([
  ["a missing sdk", new TelegramLoginError("sdk_unavailable")],
  ["csp block", new TelegramLoginError("blocked")],
])("opens the code dialog instead of an error on %s", async (_label, error) => {
  seedChatAuth({ browserToken: "browser-1" });
  const chat = await openChat();
  vi.mocked(loginViaTelegram).mockRejectedValueOnce(error);
  vi.mocked(fetchTelegramCodeBot).mockResolvedValueOnce("hse_notes_bot");

  await act(() => chat.current.login());

  expect(chat.current.loginError).toBeNull();
  expect(chat.current.codeLogin).toMatchObject({
    bot: BOT,
    status: { kind: "idle" },
  });
});

it.each([
  ["popup closed", new TelegramLoginCancelled("popup")],
  ["popup timeout", new TelegramLoginError("timeout")],
  ["missing token", new TelegramLoginError("missing_token")],
])(
  "opens code dialog on the next press after %s, and closing it returns to Telegram",
  async (_label, error) => {
    seedChatAuth({ browserToken: "browser-1" });
    const chat = await openChat();
    vi.mocked(loginViaTelegram).mockRejectedValueOnce(error);

    await act(() => chat.current.login());
    expect(chat.current.codeLogin).toBeNull();

    // Next press skips Telegram popup and opens the code dialog directly.
    vi.mocked(fetchTelegramCodeBot).mockResolvedValueOnce("hse_notes_bot");
    await act(() => chat.current.login());
    expect(loginViaTelegram).toHaveBeenCalledTimes(1);
    expect(chat.current.codeLogin?.bot).toEqual(BOT);

    // Closing the code dialog without logging in returns the next press to Telegram.
    act(() => {
      chat.current.closeCodeLogin?.();
    });
    expect(chat.current.codeLogin).toBeNull();

    const signedIn = { ...allowance, tier: "student" as const, user: { id: 5, name: "Олег" } };
    mockLogin(signedIn);
    vi.mocked(ensureChatAllowance).mockResolvedValue(signedIn);
    await act(() => chat.current.login());
    expect(loginViaTelegram).toHaveBeenCalledTimes(2);
    expect(chat.current.user).toEqual(signedIn.user);
  },
);

it.each([
  ["popup_blocked", "Разреши всплывающие окна"],
  ["activation_expired", "Нажми еще раз"],
] as const)("keeps today's prompt and stays on Telegram after %s", async (reason, expectedText) => {
  seedChatAuth({ browserToken: "browser-1" });
  const chat = await openChat();
  vi.mocked(loginViaTelegram).mockRejectedValueOnce(new TelegramLoginError(reason));

  await act(() => chat.current.login());
  expect(chat.current.codeLogin).toBeNull();
  expect(chat.current.loginError).toContain(expectedText);

  // Next press still uses Telegram, not the code dialog.
  const signedIn = { ...allowance, tier: "default" as const, user: { id: 2, name: "Иван" } };
  mockLogin(signedIn);
  vi.mocked(ensureChatAllowance).mockResolvedValue(signedIn);
  await act(() => chat.current.login());
  expect(loginViaTelegram).toHaveBeenCalledTimes(2);
  expect(fetchTelegramCodeBot).not.toHaveBeenCalled();
});

it("keeps the dialog open with the reason and a retry when the server does not name the bot", async () => {
  seedChatAuth({ browserToken: "browser-1" });
  const chat = await openChat();
  vi.mocked(loginViaTelegram).mockRejectedValueOnce(new TelegramLoginError("sdk_unavailable"));
  vi.mocked(fetchTelegramCodeBot)
    .mockRejectedValueOnce(new Error("HTTP 503"))
    .mockResolvedValueOnce("hse_notes_bot");

  await act(() => chat.current.login());
  expect(chat.current.codeLogin?.bot).toEqual({ kind: "failed", detail: "HTTP 503" });

  await act(async () => {
    await chat.current.retryCodeBot?.();
  });
  expect(chat.current.codeLogin?.bot).toEqual(BOT);
});

it("signs a new browser in without a browser check and shows the accepted code before closing", async () => {
  const signedIn = {
    browserToken: "minted-browser",
    tier: "student" as const,
    user: { id: 9, name: "Нина" },
  };
  vi.mocked(loginViaTelegramCode).mockImplementationOnce(() => {
    seedChatAuth({ ...signedIn, sessionToken: "code-session" });
    return Promise.resolve(signedIn);
  });
  const chat = await openChat();
  vi.mocked(loginViaTelegram).mockRejectedValueOnce(new TelegramLoginError("blocked"));
  vi.mocked(fetchTelegramCodeBot).mockResolvedValueOnce("hse_notes_bot");
  await act(() => chat.current.login());
  const dialog = document.querySelector("dialog:has(#ai-code-input)");
  expect(dialog).not.toBeNull();

  vi.useFakeTimers();
  let submitting: Promise<void> | undefined;
  await act(async () => {
    submitting = chat.current.submitLoginCode?.("482915");
    await vi.advanceTimersByTimeAsync(0);
  });
  // The account is in place behind the dialog, and the dialog is the same element, not a new one.
  expect(chat.current.user).toEqual(signedIn.user);
  expect(chat.current.codeLogin?.status).toEqual({ kind: "ok" });
  expect(document.querySelector("dialog:has(#ai-code-input)")).toBe(dialog);

  await act(async () => {
    await vi.runAllTimersAsync();
    await submitting;
  });
  expect(chat.current.codeLogin).toBeNull();
  expect(ensureChatAllowance).not.toHaveBeenCalled();
});

it("sends the question waiting for the login only after the dialog has faded out", async () => {
  const chat = await openChat();
  await act(() => chat.current.send("Вопрос до входа"));
  refuseLatestSend({ code: "auth_required" });
  const signedIn = { ...allowance, tier: "student" as const, user: { id: 9, name: "Нина" } };
  vi.mocked(loginViaTelegramCode).mockImplementationOnce(() => {
    seedChatAuth({ ...signedIn, sessionToken: "code-session" });
    return Promise.resolve(signedIn);
  });
  vi.mocked(loginViaTelegram).mockRejectedValueOnce(new TelegramLoginError("blocked"));
  vi.mocked(fetchTelegramCodeBot).mockResolvedValueOnce("hse_notes_bot");
  await act(() => chat.current.login());
  const dialog = document.querySelector<HTMLDialogElement>("dialog:has(#ai-code-input)");
  const openStatesAtSend: (boolean | undefined)[] = [];
  vi.mocked(openChatMessageStream).mockClear();
  vi.mocked(openChatMessageStream).mockImplementation(() => {
    openStatesAtSend.push(dialog?.open);
    return { stop: vi.fn(), disconnect: vi.fn() };
  });

  vi.useFakeTimers();
  await act(async () => {
    void chat.current.submitLoginCode?.("482915");
    await vi.advanceTimersByTimeAsync(1100);
  });
  expect(chat.current.codeLogin).toBeNull();
  expect(dialog?.open).toBe(true);
  expect(openChatMessageStream).not.toHaveBeenCalled();

  await act(async () => {
    await vi.advanceTimersByTimeAsync(1000);
  });
  expect(openStatesAtSend).toEqual([false]);
});

it("maps wrong code and 429 Retry-After responses to dialog statuses", async () => {
  seedChatAuth({ browserToken: "browser-1" });
  const chat = await openChat();
  vi.mocked(loginViaTelegram).mockRejectedValueOnce(new TelegramLoginError("blocked"));
  vi.mocked(fetchTelegramCodeBot).mockResolvedValueOnce("hse_notes_bot");
  await act(() => chat.current.login());

  vi.mocked(loginViaTelegramCode).mockRejectedValueOnce(
    new TelegramCodeSubmitError("invalid", "Код не подошел"),
  );
  await act(async () => {
    await chat.current.submitLoginCode?.("111111");
  });
  expect(chat.current.codeLogin?.status).toEqual({ kind: "invalid" });

  vi.mocked(loginViaTelegramCode).mockRejectedValueOnce(
    new TelegramCodeSubmitError("rate_limited", "Лимит", 185),
  );
  await act(async () => {
    await chat.current.submitLoginCode?.("222222");
  });
  expect(chat.current.codeLogin?.status).toEqual({ kind: "rate_limited", minutes: 4 });
});

it("closes the code dialog and preserves the newer session if another tab logs in meanwhile", async () => {
  seedChatAuth({ browserToken: "browser-1" });
  const chat = await openChat();
  vi.mocked(loginViaTelegram).mockRejectedValueOnce(new TelegramLoginError("blocked"));
  vi.mocked(fetchTelegramCodeBot).mockResolvedValueOnce("hse_notes_bot");
  await act(() => chat.current.login());
  expect(chat.current.codeLogin).not.toBeNull();

  await act(async () => {
    seedChatAuth({
      browserToken: "browser-1",
      sessionToken: "other-tab-session",
      tier: "student",
      user: { id: 77, name: "Другая вкладка" },
    });
    globalThis.dispatchEvent(new StorageEvent("storage", { key: "hse_chat_auth" }));
    await Promise.resolve();
  });

  expect(chat.current.codeLogin).toBeNull();
  expect(chat.current.user).toEqual({ id: 77, name: "Другая вкладка" });
  expect(readStoredAuth().sessionToken).toBe("other-tab-session");
});

it("opens the dialog before the bot is named, and closing the panel closes it for good", async () => {
  seedChatAuth({ browserToken: "browser-1" });
  const chat = await openChat();
  vi.mocked(loginViaTelegram).mockRejectedValueOnce(new TelegramLoginError("blocked"));
  const pending = Promise.withResolvers<string>();
  vi.mocked(fetchTelegramCodeBot).mockReturnValueOnce(pending.promise);

  let login: Promise<void> | undefined;
  await act(async () => {
    login = chat.current.login();
    await Promise.resolve();
  });
  await vi.waitFor(() => {
    expect(chat.current.codeLogin?.bot).toEqual({ kind: "loading" });
  });
  act(() => {
    chat.current.close();
  });
  await act(async () => {
    pending.resolve("hse_notes_bot");
    await login;
  });

  expect(chat.current.isLoginBusy).toBe(false);
  expect(chat.current.codeLogin).toBeNull();
});

it("submits a code after the panel was reopened while an earlier code was still being checked", async () => {
  const chat = await openChat();
  vi.mocked(fetchTelegramCodeBot).mockResolvedValue("hse_notes_bot");
  vi.mocked(loginViaTelegram).mockRejectedValue(new TelegramLoginError("blocked"));
  await act(() => chat.current.login());
  const earlier = Promise.withResolvers<never>();
  const later = Promise.withResolvers<never>();
  vi.mocked(loginViaTelegramCode)
    .mockReturnValueOnce(earlier.promise)
    .mockReturnValueOnce(later.promise);
  const submit = async (code: string) => {
    await act(async () => {
      void chat.current.submitLoginCode?.(code);
      await Promise.resolve();
    });
  };
  await submit("111111");
  act(() => {
    chat.current.close();
  });
  await act(async () => {
    chat.current.toggle();
    await Promise.resolve();
  });
  await act(() => chat.current.login());
  await submit("222222");
  expect(loginViaTelegramCode).toHaveBeenCalledTimes(2);

  // The end of the earlier request neither shows in the new dialog nor lets its code go twice.
  await act(async () => {
    earlier.reject(new Error("aborted"));
    await Promise.resolve();
  });
  expect(chat.current.codeLogin?.status).toEqual({ kind: "checking" });
  await submit("222222");
  expect(loginViaTelegramCode).toHaveBeenCalledTimes(2);
});

it("opens no dialog when Telegram turns out to be blocked after the chat was closed", async () => {
  const chat = await openChat();
  const popup = Promise.withResolvers<never>();
  vi.mocked(loginViaTelegram).mockReturnValueOnce(popup.promise);
  let login: Promise<void> | undefined;
  await act(async () => {
    login = chat.current.login();
    await Promise.resolve();
  });
  act(() => {
    chat.current.close();
  });
  await act(async () => {
    popup.reject(new TelegramLoginError("blocked"));
    await login;
  });
  expect(chat.current.codeLogin).toBeNull();
  expect(chat.current.isLoginBusy).toBe(false);
  expect(fetchTelegramCodeBot).not.toHaveBeenCalled();
});

it("ignores a late failure of the bot name once the code is accepted", async () => {
  const signedIn = { ...allowance, tier: "student" as const, user: { id: 9, name: "Нина" } };
  vi.mocked(loginViaTelegramCode).mockImplementationOnce(() => {
    seedChatAuth({ ...signedIn, sessionToken: "code-session" });
    return Promise.resolve(signedIn);
  });
  const chat = await openChat();
  vi.mocked(loginViaTelegram).mockRejectedValueOnce(new TelegramLoginError("blocked"));
  const bot = Promise.withResolvers<string>();
  vi.mocked(fetchTelegramCodeBot).mockReturnValueOnce(bot.promise);
  await act(async () => {
    void chat.current.login();
    await Promise.resolve();
  });
  await vi.waitFor(() => {
    expect(chat.current.codeLogin?.bot).toEqual({ kind: "loading" });
  });
  await act(async () => {
    void chat.current.submitLoginCode?.("482915");
    await Promise.resolve();
  });
  await vi.waitFor(() => {
    expect(chat.current.codeLogin?.status).toEqual({ kind: "ok" });
  });
  await act(async () => {
    bot.reject(new Error("HTTP 503"));
    await Promise.resolve();
  });
  expect(chat.current.codeLogin?.bot).toEqual({ kind: "loading" });
});
