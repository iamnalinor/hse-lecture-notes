import type { ReactNode } from "react";

import { act, renderHook, waitFor } from "@testing-library/react";
import { MemoryRouter, useNavigate } from "react-router";
import { expect, it, vi } from "vitest";

import { TelegramLoginCancelled, TelegramLoginError } from "#web/api/chat/abort.ts";
import { ensureBrowserAllowance } from "#web/api/chat/access.ts";
import {
  ensureChatAllowance,
  fetchChatRunStatus,
  fetchChatThread,
  loginViaTelegram,
  type ThreadResponse,
} from "#web/api/chat/client.ts";
import { readStoredAuth, saveDegraded } from "#web/api/chat/storage.ts";
import { openChatMessageStream } from "#web/api/chat/stream.ts";
import { ChatProvider, useChat } from "#web/shared/chat/session/context.tsx";
import { forgetDraftsInMemory } from "#web/shared/chat/session/draft-storage.ts";
import { makeAssistantMsg, makeUserMsg } from "#web/shared/chat/stream/helpers.ts";

import { seedChatAuth } from "../../../../support/chat-auth.ts";
import { sessionTokens } from "../../../../support/session-tokens.ts";

const { allowance, chatWrapper, mockLogin, mount, noHistory, refuseLatestSend, thread } =
  await vi.hoisted(async () => await import("../../../../support/chat-session.tsx"));

it("does not let a detached allowance request overwrite the next chat or its checking status", async () => {
  const pending = Promise.withResolvers<typeof allowance>();
  vi.mocked(ensureChatAllowance).mockImplementationOnce((_hooks, options) => {
    options?.onChecking?.();
    return pending.promise;
  });
  const chat = mount();
  let sending: Promise<void> | undefined;
  act(() => {
    sending = chat.current.send("first");
  });
  act(() => {
    chat.current.newChat();
  });
  expect(chat.current.isCheckingBrowser).toBe(false);
  await act(() => chat.current.send("second"));
  await act(async () => {
    pending.resolve(allowance);
    await sending;
  });
  expect(chat.current.messages[0]?.contentTex).toBe("second");
  expect(chat.current.isStreaming).toBe(true);
  expect(openChatMessageStream).toHaveBeenCalledOnce();
});

it("discards another account's late history after a storage event", async () => {
  seedChatAuth({ browserToken: "browser" });
  seedChatAuth({ sessionToken: "account1", tier: "student", user: { id: 1, name: "one" } });
  const pending = Promise.withResolvers<ThreadResponse>();
  vi.mocked(fetchChatThread)
    .mockReturnValueOnce(pending.promise)
    .mockResolvedValueOnce(thread("two"));
  const chat = mount();
  await act(async () => {
    chat.current.toggle();
    await Promise.resolve();
  });
  await act(async () => {
    seedChatAuth({ sessionToken: "account2", tier: "student", user: { id: 2, name: "two" } });
    globalThis.dispatchEvent(new StorageEvent("storage", { key: "hse_chat_auth" }));
    await Promise.resolve();
  });
  expect(chat.current.activeThreadId).toBeNull();
  await act(async () => {
    pending.resolve(thread("one"));
    await pending.promise;
  });
  expect(chat.current.threads.map((t) => t.id)).toEqual(["two"]);
});

it("keeps the last stream’s degraded state while the next allowance is checked", async () => {
  const chat = mount();
  const degraded = { active: true, restoresAt: Date.now() + 60_000 };
  await act(() => chat.current.send("first"));
  act(() =>
    vi.mocked(openChatMessageStream).mock.calls[0]?.[2].onDone({
      degraded,
      block: null,
      runId: "r",
      status: "done",
      steps: [],
      text: "answer",
    }),
  );
  await act(() => chat.current.send("second"));
  expect(chat.current.degraded).toEqual(degraded);
});

it("keeps a refused question as unsent and unlocks a quota block at its deadline", async () => {
  vi.useFakeTimers();
  const chat = mount();
  await act(() => chat.current.send("draft"));
  refuseLatestSend({ code: "tier_quota_exceeded", nextAvailableAt: Date.now() + 1000 });
  expect(chat.current.draft).toBe("");
  expect(chat.current.messages.at(-1)).toMatchObject({
    contentTex: "draft",
    unsent: { kind: "postponed" },
  });
  expect(chat.current.block?.code).toBe("tier_quota_exceeded");
  await act(() => vi.advanceTimersByTimeAsync(1000));
  expect(chat.current.block).toBeNull();
  expect(chat.current.messages.at(-1)).toMatchObject({
    contentTex: "draft",
    unsent: { kind: "postponed" },
  });
});

it("sends the pending question once after an admission refusal and successful login", async () => {
  const chat = mount();
  act(() => {
    chat.current.toggle();
  });
  await act(() => chat.current.send("Мой вопрос"));
  refuseLatestSend({ code: "auth_required" });
  expect(chat.current.messages).toHaveLength(1);
  expect(chat.current.messages[0]).toMatchObject({
    role: "user",
    contentTex: "Мой вопрос",
    unsent: { kind: "postponed" },
  });
  expect(chat.current.isStreaming).toBe(false);
  expect(chat.current.draft).toBe("");
  const signedIn = { ...allowance, tier: "student" as const, user: { id: 1, name: "one" } };
  mockLogin(signedIn);
  vi.mocked(ensureChatAllowance).mockResolvedValue(signedIn);
  const previousCalls = vi.mocked(openChatMessageStream).mock.calls.length;
  await act(() => chat.current.login());
  expect(vi.mocked(openChatMessageStream).mock.calls).toHaveLength(previousCalls + 1);
  expect(chat.current.draft).toBe("");
  expect(chat.current.messages.filter((m) => m.role === "user")).toHaveLength(1);
  expect(chat.current.messages[0]?.contentTex).toBe("Мой вопрос");
});

it("does not send at login a question the reader stopped", async () => {
  const pending = Promise.withResolvers<typeof allowance>();
  vi.mocked(ensureChatAllowance).mockReturnValueOnce(pending.promise);
  const chat = mount();
  act(() => {
    chat.current.toggle();
  });
  let sending: Promise<void> | undefined;
  act(() => {
    sending = chat.current.send("Передумал");
  });
  act(() => {
    chat.current.stop();
  });
  await act(async () => {
    pending.resolve(allowance);
    await sending;
  });
  mockLogin({ ...allowance, tier: "student", user: { id: 1, name: "one" } });
  await act(() => chat.current.login());
  expect(chat.current.user?.id).toBe(1);
  expect(chat.current.messages).toMatchObject([
    { contentTex: "Передумал", unsent: { kind: "postponed" } },
  ]);
  expect(openChatMessageStream).not.toHaveBeenCalled();
});

it("finishes in the page's chat a login started in the loading shell's", async () => {
  const done = Promise.withResolvers<undefined>();
  const signedIn = { ...allowance, tier: "student" as const, user: { id: 1, name: "one" } };
  vi.mocked(loginViaTelegram).mockImplementationOnce(async () => {
    await done.promise;
    seedChatAuth({ ...signedIn, sessionToken: "session" });
    return signedIn;
  });
  const shell = renderHook(() => useChat(), { wrapper: chatWrapper });
  act(() => {
    shell.result.current.toggle();
  });
  await waitFor(() => {
    expect(shell.result.current.isLoginBusy).toBe(false);
  });
  act(() => {
    shell.result.current.setDraft("Набрано гостем");
  });
  let login: Promise<void> | undefined;
  act(() => {
    login = shell.result.current.login();
  });
  shell.unmount();
  const page = renderHook(() => useChat(), { wrapper: chatWrapper });
  await act(async () => {
    done.resolve(undefined);
    await login;
  });
  expect(page.result.current.user?.id).toBe(1);
  expect(page.result.current.draft).toBe("Набрано гостем");
  act(() => {
    seedChatAuth({ sessionToken: null, tier: "guest", user: null });
    globalThis.dispatchEvent(new StorageEvent("storage", { key: "hse_chat_auth" }));
  });
  expect(page.result.current.draft).toBe("");
});

it("shows local browser verification only for a sent message that needs allowance", async () => {
  const pending = Promise.withResolvers<typeof allowance>();
  vi.mocked(ensureChatAllowance).mockImplementationOnce((_hooks, options) => {
    options?.onChecking?.();
    return pending.promise;
  });
  const chat = mount();
  expect(chat.current.isCheckingBrowser).toBe(false);
  let sending: Promise<void> | undefined;
  act(() => {
    sending = chat.current.send("question");
  });
  expect(chat.current.isCheckingBrowser).toBe(true);
  expect(chat.current.messages.at(-1)?.status).toBe("running");
  await act(async () => {
    pending.resolve(allowance);
    await sending;
  });
  expect(chat.current.isCheckingBrowser).toBe(false);
  expect(openChatMessageStream).toHaveBeenCalledOnce();
});

it("shows the already known degraded quota immediately and keeps it scoped to the account", () => {
  const degraded = { active: true, restoresAt: Date.now() + 120_000 };
  seedChatAuth({ sessionToken: "one", tier: "student", user: { id: 1, name: "one" } });
  saveDegraded(degraded);
  const first = mount();
  expect(first.current.degraded).toEqual(degraded);
  expect(ensureChatAllowance).not.toHaveBeenCalled();
  seedChatAuth({ sessionToken: "two", tier: "student", user: { id: 2, name: "two" } });
  const second = mount();
  expect(second.current.degraded).toEqual({ active: false });
});

it("does not automatically send an edited pending draft after login", async () => {
  const chat = mount();
  act(() => {
    chat.current.toggle();
  });
  await act(() => chat.current.send("Старый вопрос"));
  refuseLatestSend({ code: "auth_required" });
  act(() => {
    chat.current.setDraft("Новый вопрос");
  });
  const signedIn = { ...allowance, tier: "student" as const, user: { id: 1, name: "one" } };
  mockLogin(signedIn);
  vi.mocked(ensureChatAllowance).mockResolvedValue(signedIn);
  await act(() => chat.current.login());
  expect(openChatMessageStream).toHaveBeenCalledOnce();
  expect(chat.current.draft).toBe("Новый вопрос");
});

it("resumes a pending question of a new chat after login, away from the account's running answer", async () => {
  seedChatAuth({ browserToken: "browser" });
  vi.mocked(fetchChatThread).mockResolvedValue(noHistory);
  const chat = mount();
  await act(async () => {
    chat.current.toggle();
    await Promise.resolve();
  });
  await act(() => chat.current.send("Неотправленный вопрос"));
  refuseLatestSend({ code: "auth_required" });
  const signedIn = { ...allowance, tier: "student" as const, user: { id: 1, name: "one" } };
  mockLogin(signedIn);
  vi.mocked(ensureChatAllowance).mockResolvedValue(signedIn);
  // The account left another conversation while its answer was still running.
  const answer = { ...makeAssistantMsg({ course: "", docId: "" }), id: "a", runId: "r" };
  vi.mocked(fetchChatThread).mockResolvedValue(thread("running", [answer]));
  await act(async () => {
    await chat.current.login();
    await Promise.resolve();
  });
  expect(openChatMessageStream).toHaveBeenCalledTimes(2);
  expect(vi.mocked(openChatMessageStream).mock.lastCall?.[1]).toMatchObject({
    threadId: null,
    text: "Неотправленный вопрос",
  });
  expect(chat.current.activeThreadId).toBeNull();
  expect(chat.current.messages.map((message) => message.id)).not.toContain("a");
  expect(fetchChatRunStatus).not.toHaveBeenCalled();
});

it("sends the pending question after a login during which the reader moved to another page", async () => {
  const login = Promise.withResolvers<Awaited<ReturnType<typeof loginViaTelegram>>>();
  vi.mocked(loginViaTelegram).mockReturnValueOnce(login.promise);
  const view = renderHook(() => ({ chat: useChat(), go: useNavigate() }), {
    wrapper: ({ children }: { readonly children: ReactNode }) => (
      <MemoryRouter>
        <ChatProvider>{children}</ChatProvider>
      </MemoryRouter>
    ),
  }).result;
  act(() => {
    view.current.chat.toggle();
  });
  await act(() => view.current.chat.send("pending question"));
  refuseLatestSend({ code: "guest_budget_exceeded" });
  let signingIn: Promise<void> | undefined;
  act(() => {
    signingIn = view.current.chat.login();
  });
  await act(() => view.current.go("/algebra"));
  await act(async () => {
    const account = { ...allowance, tier: "student" as const, user: { id: 7, name: "Student" } };
    seedChatAuth({ ...account, sessionToken: "session" });
    vi.mocked(ensureChatAllowance).mockResolvedValue(account);
    login.resolve(account);
    await signingIn;
  });
  expect(openChatMessageStream).toHaveBeenCalledTimes(2);
  expect(vi.mocked(openChatMessageStream).mock.lastCall?.[1]).toMatchObject({
    course: "",
    text: "pending question",
  });
});

it.each(["allowance", "newer"])(
  "invalidates only the rejected allowance when the cache holds %s",
  async (cached) => {
    const chat = mount();
    await act(() => chat.current.send("Вопрос"));
    seedChatAuth({ allowanceToken: cached, allowanceExpiresAt: Date.now() + 3_600_000 });
    act(() =>
      vi
        .mocked(openChatMessageStream)
        .mock.calls[0]?.[2].onError({ code: "allowance_expired", message: "Разрешение истекло." }),
    );
    expect(readStoredAuth().allowanceToken).toBe(cached === "allowance" ? null : "newer");
  },
);

it("shows the signed-in account while browser verification is pending and after it fails", async () => {
  const account = { id: 4, name: "Читатель" };
  mockLogin({ tier: "default", user: account });
  const pending = Promise.withResolvers<typeof allowance>();
  vi.mocked(ensureChatAllowance)
    .mockReturnValueOnce(pending.promise)
    .mockResolvedValueOnce({ ...allowance, tier: "default", user: account });
  const chat = mount();
  act(() => {
    chat.current.toggle();
  });
  await waitFor(() => {
    expect(chat.current.isLoginBusy).toBe(false);
  });
  let login: Promise<void> | undefined;
  await act(async () => {
    login = chat.current.login();
    await Promise.resolve();
  });
  expect(chat.current.user).toEqual(account);
  expect(chat.current.checkingLogin).toBe(true);
  expect(chat.current.isLoginBusy).toBe(true);
  // A question sent meanwhile does not end the check: the login controls stay busy until it settles.
  act(() => {
    void chat.current.send("Вопрос");
  });
  expect(chat.current.checkingLogin).toBe(true);
  expect(chat.current.isLoginBusy).toBe(true);
  await act(async () => {
    pending.reject(new Error("cancelled"));
    await login;
  });
  expect(chat.current.user).toEqual(account);
  expect(chat.current.checkingLogin).toBe(false);
  expect(chat.current.verificationError).toContain("cancelled");
  expect(chat.current.isLoginBusy).toBe(false);
});

it("ends only the rejected stream session and reuses the allowance for the relay", async () => {
  const account = { id: 4, name: "Читатель" };
  seedChatAuth({
    allowanceExpiresAt: Date.now() + 1_200_000,
    allowanceToken: allowance.allowanceToken,
    browserToken: "browser",
    sessionToken: "expired",
    tier: "student",
    user: account,
    maxQuestionChars: 1000,
  });
  vi.mocked(ensureChatAllowance).mockResolvedValueOnce({
    ...allowance,
    tier: "student",
    user: account,
  });
  const chat = mount();
  act(() => {
    chat.current.toggle();
  });
  await waitFor(() => {
    expect(chat.current.isThreadLoading).toBe(false);
  });
  await act(() => chat.current.send("Вопрос"));
  expect(openChatMessageStream).toHaveBeenCalledExactlyOnceWith(
    "https://example.test",
    expect.objectContaining({
      allowanceToken: "allowance",
      sessionToken: "expired",
      text: "Вопрос",
    }),
    expect.anything(),
  );
  expect(chat.current.user).toEqual(account);
  const message = "Сессия истекла. Отправь вопрос еще раз как гость или войди заново.";
  act(() => {
    vi.mocked(openChatMessageStream).mock.calls[0]?.[2].onError({
      code: "session_expired",
      message,
    });
  });
  await waitFor(() => {
    expect(readStoredAuth().sessionToken).toBeNull();
  });
  expect(readStoredAuth()).toMatchObject({ browserToken: "browser", tier: "guest", user: null });
  expect(readStoredAuth().maxQuestionChars).toBeUndefined();
  expect(chat.current.isStreaming).toBe(false);
  expect(chat.current.user).toBeNull();
  expect(chat.current.draft).toBe("");
  expect(chat.current.messages).toEqual([]);
  expect(chat.current.draftError).toMatch(/вход.*войди/iu);
  const fetcher = vi.fn();
  vi.stubGlobal("fetch", fetcher);
  expect(
    await ensureBrowserAllowance({
      getContainer: () => null,
      onInteractiveOpen: vi.fn(),
      onInteractiveClose: vi.fn(),
    }),
  ).toMatchObject({ allowanceToken: "allowance" });
  expect(fetcher).not.toHaveBeenCalled();
  expect(openChatMessageStream).toHaveBeenCalledOnce();
  mockLogin({ user: account, tier: "student" });
  vi.mocked(ensureChatAllowance).mockResolvedValueOnce({
    ...allowance,
    user: account,
    tier: "student",
  });
  await act(() => chat.current.login());
  expect(chat.current.draft).toBe("Вопрос");
  expect(openChatMessageStream).toHaveBeenCalledOnce();
});

it("sends a guest's question with an explicit null session", async () => {
  seedChatAuth({ browserToken: "browser" });
  const chat = mount();
  act(() => {
    chat.current.toggle();
  });
  await waitFor(() => {
    expect(chat.current.isThreadLoading).toBe(false);
  });
  await act(() => chat.current.send("Вопрос"));
  expect(vi.mocked(openChatMessageStream).mock.calls[0]?.[1]).toMatchObject({
    sessionToken: null,
    text: "Вопрос",
  });
});

it("keeps checking the browser after the login token is renewed by another tab", async () => {
  const tokens = sessionTokens();
  const account = { tier: "default", user: { id: 1, name: "Albert" } } as const;
  vi.mocked(loginViaTelegram).mockImplementationOnce(() => {
    seedChatAuth({ ...account, sessionToken: tokens.original });
    return Promise.resolve(account);
  });
  const checking = Promise.withResolvers<typeof allowance>();
  vi.mocked(ensureChatAllowance).mockReturnValueOnce(checking.promise);
  const chat = mount();
  act(() => {
    chat.current.toggle();
  });
  await waitFor(() => {
    expect(chat.current.isLoginBusy).toBe(false);
  });
  let login: Promise<void> | undefined;
  await act(async () => {
    login = chat.current.login();
    await Promise.resolve();
  });
  act(() => {
    seedChatAuth({ sessionToken: tokens.renewed });
    globalThis.dispatchEvent(new StorageEvent("storage", { key: "hse_chat_auth" }));
  });
  expect(chat.current.checkingLogin).toBe(true);
  expect(vi.mocked(ensureChatAllowance).mock.calls[0]?.[1]?.signal?.aborted).toBe(false);
  await act(async () => {
    checking.reject(new Error("offline"));
    await login;
  });
  expect(chat.current.verificationError).toContain("offline");
});

it("keeps a login running when another tab renews the current session", async () => {
  const tokens = sessionTokens();
  const user = { id: 1, name: "Albert" };
  seedChatAuth({ sessionToken: tokens.original, tier: "default", user });
  const pending = Promise.withResolvers<never>();
  vi.mocked(loginViaTelegram).mockReturnValueOnce(pending.promise);
  const chat = mount();
  act(() => {
    chat.current.toggle();
  });
  let login: Promise<void> | undefined;
  act(() => {
    login = chat.current.switchAccount();
  });
  act(() => {
    seedChatAuth({ sessionToken: tokens.renewed, tier: "default", user });
    globalThis.dispatchEvent(new StorageEvent("storage", { key: "hse_chat_auth" }));
  });
  expect(chat.current.isLoginBusy).toBe(true);
  expect(vi.mocked(loginViaTelegram).mock.calls[0]?.[1]?.aborted).toBe(false);
  await act(async () => {
    pending.reject(new Error("offline"));
    await login;
  });
  expect(chat.current.loginError).toContain("offline");
});

it("releases login on a session change and ignores the old attempt during a new login", async () => {
  const first = Promise.withResolvers<never>();
  const second = Promise.withResolvers<never>();
  vi.mocked(loginViaTelegram)
    .mockReturnValueOnce(first.promise)
    .mockReturnValueOnce(second.promise);
  const chat = mount();
  act(() => {
    chat.current.toggle();
  });
  let oldLogin: Promise<void> | undefined;
  act(() => {
    oldLogin = chat.current.login();
  });
  expect(chat.current.isLoginBusy).toBe(true);
  act(() => {
    seedChatAuth({ sessionToken: "two", tier: "default", user: { id: 2, name: "Two" } });
    globalThis.dispatchEvent(new StorageEvent("storage", { key: "hse_chat_auth" }));
  });
  expect(chat.current.isLoginBusy).toBe(false);
  expect(vi.mocked(loginViaTelegram).mock.calls[0]?.[1]?.aborted).toBe(true);
  let newLogin: Promise<void> | undefined;
  act(() => {
    newLogin = chat.current.switchAccount();
  });
  await act(async () => {
    first.reject(new Error("Chat session changed"));
    await oldLogin;
  });
  expect(chat.current.isLoginBusy).toBe(true);
  expect(chat.current.loginError).toBeNull();
  await act(async () => {
    second.reject(new TelegramLoginCancelled());
    await newLogin;
  });
  expect(chat.current.isLoginBusy).toBe(false);
});

it("discards a former account's verification after another tab switches accounts", async () => {
  const first = { sessionToken: "one", tier: "student", user: { id: 1, name: "One" } } as const;
  const second = { sessionToken: "two", tier: "extended", user: { id: 2, name: "Two" } } as const;
  vi.mocked(loginViaTelegram).mockImplementationOnce(() => {
    seedChatAuth(first);
    return Promise.resolve(first);
  });
  const verification = Promise.withResolvers<typeof allowance>();
  vi.mocked(ensureChatAllowance).mockReturnValueOnce(verification.promise);
  const chat = mount();
  act(() => {
    chat.current.toggle();
  });
  await waitFor(() => {
    expect(chat.current.isLoginBusy).toBe(false);
  });
  let login: Promise<void> | undefined;
  await act(async () => {
    login = chat.current.login();
    await Promise.resolve();
  });
  expect(chat.current.checkingLogin).toBe(true);
  act(() => {
    seedChatAuth(second);
    globalThis.dispatchEvent(new StorageEvent("storage", { key: "hse_chat_auth" }));
  });
  expect(chat.current.user).toEqual(second.user);
  await act(async () => {
    verification.reject(new Error("Chat session changed"));
    await login;
  });
  expect(chat.current.verificationError).toBeNull();
  expect(chat.current.isLoginBusy).toBe(false);
});

it("does not send an old draft using credentials another tab already replaced", async () => {
  seedChatAuth({ sessionToken: "one", user: { id: 1, name: "One" }, tier: "student" });
  const chat = mount();
  act(() => {
    chat.current.setDraft("Private question");
  });
  seedChatAuth({ sessionToken: "two", user: { id: 2, name: "Two" }, tier: "extended" });
  await act(() => chat.current.send());
  expect(ensureChatAllowance).not.toHaveBeenCalled();
  expect(openChatMessageStream).not.toHaveBeenCalled();
});

it.each([
  ["popup_blocked", "Разреши всплывающие окна"],
  ["activation_expired", "Нажми еще раз"],
  ["timeout", "3 минуты"],
  ["missing_token", "не вернул токен"],
] as const)("unlocks login and explains the Telegram failure: %s", async (reason, detail) => {
  const chat = mount();
  await act(async () => {
    chat.current.toggle();
    await Promise.resolve();
  });
  vi.mocked(loginViaTelegram).mockRejectedValueOnce(new TelegramLoginError(reason));
  await act(() => chat.current.switchAccount());
  expect(chat.current.isLoginBusy).toBe(false);
  expect(chat.current.loginError).toContain(detail);
  expect(chat.current.loginError).not.toContain("Telegram login failed");
});

it("shows a retryable Telegram error after a failed exchange and clears it on cancellation", async () => {
  const user = { id: 7, name: "Старый аккаунт" };
  seedChatAuth({ sessionToken: "old", tier: "default", user });
  const chat = mount();
  await act(async () => {
    chat.current.toggle();
    await Promise.resolve();
  });
  vi.mocked(loginViaTelegram).mockRejectedValueOnce(new Error("exchange unavailable"));
  await act(() => chat.current.switchAccount());
  expect(chat.current.loginError).toContain("exchange unavailable");
  expect(chat.current.user).toEqual(user);
  vi.mocked(loginViaTelegram).mockRejectedValueOnce(new TelegramLoginCancelled());
  await act(() => chat.current.switchAccount());
  expect(chat.current.loginError).toBeNull();
  expect(chat.current.user).toEqual(user);
});

/** The allowance the page already holds, as the real `ensureChatAllowance` answers from storage. */

it("preserves an admission block when the same account signs in again", async () => {
  const user = { id: 1, name: "One" };
  const signedIn = { ...allowance, tier: "student" as const, user };
  seedChatAuth({ user, sessionToken: "old", tier: "student" });
  vi.mocked(ensureChatAllowance).mockResolvedValue(signedIn);
  const chat = mount();
  act(() => {
    chat.current.toggle();
  });
  await act(() => chat.current.send("Question"));
  refuseLatestSend({ code: "rate_limited", retryAfterSec: 60 });

  mockLogin(signedIn);
  await act(() => chat.current.switchAccount());
  expect(loginViaTelegram).toHaveBeenCalledOnce();
  expect(chat.current.block).toEqual({ code: "rate_limited", retryAfterSec: 60 });
  expect(openChatMessageStream).toHaveBeenCalledOnce();
});

it("clears a tier-specific block when the same account receives a new tier", async () => {
  const user = { id: 1, name: "One" };
  seedChatAuth({ user, sessionToken: "s", tier: "student" });
  vi.mocked(ensureChatAllowance).mockResolvedValueOnce({
    ...allowance,
    tier: "student",
    user,
  });
  const chat = mount();
  await act(() => chat.current.send("Question"));
  refuseLatestSend({ code: "tier_quota_exceeded" });
  expect(chat.current.block?.code).toBe("tier_quota_exceeded");
  act(() => {
    chat.current.setDraft("new draft");
    seedChatAuth({ tier: "extended" });
    globalThis.dispatchEvent(new StorageEvent("storage", { key: "hse_chat_auth" }));
  });
  expect(chat.current.block).toBeNull();
  expect(chat.current.draft).toBe("new draft");
});

it.each([
  { draft: "Вопрос гостя", isSiteUpdated: false },
  { draft: "", isSiteUpdated: false },
  { draft: "", isSiteUpdated: true },
])(
  "stays in the guest's new chat after a login, not in the account's earlier thread (%o)",
  async ({ draft, isSiteUpdated }) => {
    const account = { ...allowance, tier: "student" as const, user: { id: 1, name: "one" } };
    seedChatAuth({ ...account, sessionToken: "session" });
    vi.mocked(fetchChatThread).mockImplementation((id) => Promise.resolve(thread(id ?? "latest")));
    const first = renderHook(() => useChat(), { wrapper: chatWrapper });
    let chat = first.result;
    await act(async () => {
      chat.current.toggle();
      await Promise.resolve();
    });
    await act(async () => {
      chat.current.selectThread("old");
      await Promise.resolve();
    });
    expect(chat.current.activeThreadId).toBe("old");
    await act(async () => {
      seedChatAuth({ ...allowance, sessionToken: null });
      globalThis.dispatchEvent(new Event("hse-chat-session-expired"));
      await Promise.resolve();
    });
    expect(chat.current.user).toBeNull();
    act(() => {
      chat.current.newChat();
      chat.current.setDraft(draft);
    });
    if (isSiteUpdated) {
      first.unmount();
      forgetDraftsInMemory();
      chat = mount();
      await act(async () => {
        chat.current.toggle();
        await Promise.resolve();
      });
    }
    mockLogin(account);
    await act(async () => {
      await chat.current.login();
      await Promise.resolve();
    });
    expect(chat.current.user?.id).toBe(1);
    expect(chat.current.activeThreadId).toBeNull();
    expect(chat.current.draft).toBe(draft);
  },
);

const rateLimitedChat = async () => {
  const chat = mount();
  await act(() => chat.current.send("Question"));
  refuseLatestSend({ code: "rate_limited", retryAfterSec: 60 });
  return chat;
};

it("blocks suggested questions during a rate limit", async () => {
  const chat = await rateLimitedChat();
  await act(() => chat.current.send("Suggestion"));
  expect(openChatMessageStream).toHaveBeenCalledOnce();
  expect(chat.current.block?.code).toBe("rate_limited");
});

it("blocks regeneration during a rate limit", async () => {
  const chat = await rateLimitedChat();
  const page = { course: "", docId: "" };
  vi.mocked(fetchChatThread).mockResolvedValueOnce(
    thread("old", [
      makeUserMsg("First", null, page),
      { ...makeAssistantMsg(page), id: "answer", status: "done" },
    ]),
  );
  await act(async () => {
    chat.current.selectThread("old");
    await Promise.resolve();
  });
  expect(chat.current.messages.at(-1)?.id).toBe("answer");
  await act(() => chat.current.retryMessage("answer"));
  expect(openChatMessageStream).toHaveBeenCalledOnce();
  expect(chat.current.block?.code).toBe("rate_limited");
});

it.each([
  { status: 503, tier: "student", limit: 2000 },
  { status: 200, tier: "extended", limit: 3800 },
])("sends with account hints after HTTP $status", async ({ status, tier, limit }) => {
  const actual = await import("#web/api/chat/account.ts");
  vi.mocked(ensureChatAllowance).mockImplementationOnce(actual.ensureChatAllowance);
  const user = { id: 1, name: "One" };
  seedChatAuth({ ...allowance, user, tier: "student", sessionToken: "session" });
  const fetchMock = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(
      Response.json(
        { user: { ...user, name: "Updated" }, tier: "extended", maxQuestionChars: 3800 },
        { status },
      ),
    );
  vi.stubGlobal("fetch", fetchMock);
  const chat = mount();
  await act(async () => {
    chat.current.toggle();
    await Promise.resolve();
  });
  await act(() => chat.current.send("Question"));
  expect(fetchMock).toHaveBeenCalledExactlyOnceWith(
    expect.stringMatching(/\/v1\/account$/u),
    expect.objectContaining({ method: "GET" }),
  );
  const headers = new Headers(fetchMock.mock.calls[0]?.[1]?.headers);
  expect(headers.get("X-Allowance-Token")).toBe("allowance");
  expect(headers.get("X-Session-Token")).toBe("session");
  expect(headers.get("X-Browser-Token")).toBe("browser");
  expect(openChatMessageStream).toHaveBeenCalledOnce();
  expect(chat.current.tier).toBe(tier);
  expect(chat.current.maxQuestionChars).toBe(limit);
  expect(chat.current.user?.name).toBe(status === 200 ? "Updated" : "One");
  expect(readStoredAuth().tier).toBe(tier);
});
