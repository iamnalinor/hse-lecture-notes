import type { ReactNode } from "react";

import { act, renderHook } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, expect, vi } from "vitest";

import type { ChatBlock, ChatMessage } from "#web/domain/chat/model.ts";

import {
  type ChatAccess,
  ensureChatAllowance,
  fetchChatThread,
  loginViaTelegram,
  type ThreadResponse,
} from "#web/api/chat/client.ts";
import { readStoredAuth } from "#web/api/chat/storage.ts";
import { openChatMessageStream } from "#web/api/chat/stream.ts";
import { CaptchaHost } from "#web/shared/captcha/captcha-host.tsx";
import { ChatProvider, useChat } from "#web/shared/chat/session/context.tsx";
import { forgetShownThreads } from "#web/shared/chat/session/shown-threads.ts";
import { makeAssistantMsg, makeUserMsg } from "#web/shared/chat/stream/helpers.ts";

import { seedChatAuth } from "./chat-auth.ts";

vi.mock("#web/api/chat/client.ts", () => ({
  ensureChatAllowance: vi.fn(),
  fetchChatRunStatus: vi.fn(),
  fetchChatThread: vi.fn(),
  fetchTelegramCodeBot: vi.fn(),
  getChatEnvConfig: () => ({ apiUrl: "https://example.test" }),
  isChatConfigured: () => true,
  loginViaTelegram: vi.fn(),
  loginViaTelegramCode: vi.fn(),
  verifyBrowserTokenForCodeLogin: vi.fn(),
}));
vi.mock("#web/api/chat/stream.ts", () => ({ openChatMessageStream: vi.fn() }));
vi.mock("#web/api/chat/widgets.ts", () => ({
  cancelActiveTurnstile: vi.fn(),
  warmupChatWidgets: vi.fn(),
  loadTelegramSdk: () => Promise.resolve(),
}));

export const mount = () =>
  renderHook(() => useChat(), {
    wrapper: ({ children }: { readonly children: ReactNode }) => (
      <MemoryRouter>
        <ChatProvider>{children}</ChatProvider>
        <CaptchaHost />
      </MemoryRouter>
    ),
  }).result;

export const mockLogin = (account: Awaited<ReturnType<typeof loginViaTelegram>>): void => {
  vi.mocked(loginViaTelegram).mockImplementationOnce(() => {
    seedChatAuth({ ...account, sessionToken: "session" });
    return Promise.resolve(account);
  });
};

export const thread = (id: string, messages: readonly ChatMessage[] = []): ThreadResponse => ({
  requestedThreadMissing: false,
  thread: { id, title: id, messages, createdAt: 1, updatedAt: 1 },
  threads: [{ id, title: id, updatedAt: 1 }],
});

export const allowance = {
  allowanceExpiresAt: Date.now() + 600_000,
  allowanceToken: "allowance",
  browserToken: "browser",
  tier: "guest",
  user: null,
} as const;

export const refuseLatestSend = (block: ChatBlock): void => {
  const callbacks = vi.mocked(openChatMessageStream).mock.lastCall?.[2];
  expect(callbacks).toBeDefined();
  act(() => callbacks?.onError({ code: block.code, message: "Запрос отклонен.", block }));
};

export const noHistory: ThreadResponse = {
  requestedThreadMissing: false,
  thread: null,
  threads: [],
};

beforeEach(() => {
  vi.resetAllMocks();
  forgetShownThreads();
  localStorage.clear();
  vi.mocked(fetchChatThread).mockResolvedValue(noHistory);
  vi.mocked(ensureChatAllowance).mockResolvedValue(allowance);
  vi.mocked(openChatMessageStream).mockReturnValue({ stop: vi.fn(), disconnect: vi.fn() });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

export const chatWrapper = ({ children }: { readonly children: ReactNode }) => (
  <MemoryRouter>
    <ChatProvider>{children}</ChatProvider>
  </MemoryRouter>
);

export const cachedAccess = (): ChatAccess => {
  const auth = readStoredAuth();
  return {
    allowanceExpiresAt: auth.allowanceExpiresAt,
    allowanceToken: auth.allowanceToken ?? "",
    browserToken: auth.browserToken ?? "",
    maxQuestionChars: auth.maxQuestionChars,
    tier: auth.tier,
    user: auth.user,
  };
};

export const withHistory = (id: string, messages: readonly ChatMessage[] = []): ThreadResponse => ({
  ...thread(id, messages),
  threads: [
    { id: "algebra", title: "Алгебра", updatedAt: 2 },
    { id: "calculus", title: "Матанализ", updatedAt: 1 },
  ],
});
export const openAlgebra = async () => {
  seedChatAuth({ browserToken: "browser" });
  vi.mocked(fetchChatThread)
    .mockResolvedValueOnce(noHistory)
    .mockResolvedValueOnce(
      withHistory("algebra", [makeUserMsg("Про группы", null, { course: "", docId: "" })]),
    );
  const chat = mount();
  await act(async () => {
    chat.current.toggle();
    await Promise.resolve();
  });
  await act(async () => {
    chat.current.selectThread("algebra");
    await Promise.resolve();
  });
  expect(chat.current.activeThreadId).toBe("algebra");
  return chat;
};
export const selectCalculus = async (chat: ReturnType<typeof mount>) => {
  await act(async () => {
    chat.current.selectThread("calculus");
    await Promise.resolve();
  });
};
export const failToOpenCalculus = async (chat: ReturnType<typeof mount>) => {
  vi.mocked(fetchChatThread).mockRejectedValueOnce(new Error("offline"));
  await selectCalculus(chat);
};

const namedHistory = (requested?: null | string): Promise<ThreadResponse> =>
  Promise.resolve(withHistory(requested ?? "none"));
export const shownEarlier = async (id: string) => {
  seedChatAuth({ browserToken: "browser" });
  vi.mocked(fetchChatThread).mockImplementation(namedHistory);
  const earlier = renderHook(() => useChat(), { wrapper: chatWrapper });
  await act(async () => {
    earlier.result.current.toggle();
    await Promise.resolve();
  });
  await act(async () => {
    earlier.result.current.selectThread(id);
    await Promise.resolve();
  });
  earlier.unmount();
  vi.mocked(fetchChatThread).mockClear().mockImplementation(namedHistory);
};
export const lastThread = () => shownEarlier("last");

export const disconnectRequest = async (chat: ReturnType<typeof mount>, text: string) => {
  await act(() => chat.current.send(text));
  const call = vi.mocked(openChatMessageStream).mock.calls.at(-1);
  if (call === undefined) {
    throw new Error("Missing send");
  }
  act(() => {
    call[2].onCloseUnexpected();
  });
  return call[1].clientRequestId;
};

export const restoreAlgebra = async (
  chat: ReturnType<typeof mount>,
  messages: readonly ChatMessage[] = [],
) => {
  vi.mocked(fetchChatThread).mockResolvedValueOnce(withHistory("calculus"));
  await selectCalculus(chat);
  vi.mocked(fetchChatThread).mockResolvedValueOnce(withHistory("algebra", messages));
  await act(async () => {
    chat.current.selectThread("algebra");
    await Promise.resolve();
  });
};

export const openSavedNullRun = async () => {
  const page = { course: "", docId: "" };
  const question = {
    ...makeUserMsg("Сохраненный вопрос", { label: "Лекция", tex: "Старая цитата" }, page),
    id: "saved-q",
    seq: 1,
  };
  const answer = {
    ...makeAssistantMsg(page),
    id: "saved-a",
    seq: 2,
    runId: null,
    status: "done" as const,
    contentTex: "Сохраненный ответ",
  };
  await lastThread();
  vi.mocked(fetchChatThread).mockResolvedValueOnce(thread("last", [question, answer]));
  const chat = mount();
  await act(async () => {
    chat.current.toggle();
    await Promise.resolve();
  });
  return { chat, question, answer };
};
