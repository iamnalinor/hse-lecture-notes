import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, type Mock, vi } from "vitest";

import type { CodeLoginDialogState } from "#web/shared/chat/session/use-code-login.ts";

import { CodeLoginDialog } from "#web/shared/chat/panel/code-login-dialog.tsx";
import { useShownLogin } from "#web/shared/chat/session/use-shown-login.ts";

const state: {
  clearCodeLoginStatus: Mock<() => void>;
  closeCodeLogin: Mock<() => void>;
  codeLogin: CodeLoginDialogState | null;
  retryCodeBot: Mock<() => Promise<void>>;
  submitLoginCode: Mock<(code: string) => Promise<void>>;
  turnstileOpen: boolean;
} = {
  clearCodeLoginStatus: vi.fn(),
  closeCodeLogin: vi.fn(),
  codeLogin: null,
  retryCodeBot: vi.fn().mockResolvedValue(undefined),
  submitLoginCode: vi.fn().mockResolvedValue(undefined),
  turnstileOpen: false,
};

const Dialog = (props: typeof state) => (
  <CodeLoginDialog
    login={props}
    shown={useShownLogin(props.codeLogin, props.turnstileOpen)}
    turnstileOpen={props.turnstileOpen}
  />
);
const dialogOf = () => <Dialog {...state} />;

afterEach(() => {
  vi.clearAllMocks();
  vi.unstubAllGlobals();
  state.codeLogin = null;
  state.turnstileOpen = false;
});

const BOT = { kind: "ready", username: "hse_notes_bot" } as const;
const IDLE_STATUS: CodeLoginDialogState["status"] = { kind: "idle" };

const renderOpen = (status: CodeLoginDialogState["status"] = IDLE_STATUS) => {
  state.codeLogin = { bot: BOT, status };
  return render(dialogOf());
};

it("renders the three steps without Telegram links, copies the bot handle, and focuses the OTP input", async () => {
  const writeText = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal("navigator", { clipboard: { writeText } });
  renderOpen();

  const dialog = screen.getByRole("dialog", { name: "Вход через Telegram" });
  expect(dialog).toBeInTheDocument();
  expect(dialog.querySelector("a")).toBeNull();
  expect(screen.getByText("@hse_notes_bot")).toBeInTheDocument();

  const input = screen.getByLabelText("Код из Telegram");
  expect(input).toHaveAttribute("inputmode", "numeric");
  expect(input).toHaveAttribute("autocomplete", "one-time-code");
  expect(input).toHaveFocus();

  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Копировать имя бота" }));
    await Promise.resolve();
  });
  expect(writeText).toHaveBeenCalledWith("@hse_notes_bot");
  expect(screen.getByText("Скопировано")).toBeInTheDocument();
  expect(screen.getByText("Имя бота скопировано")).toBeInTheDocument();
});

it("takes a code before the bot is named, and keeps it when naming the bot fails and is retried", () => {
  state.codeLogin = { bot: { kind: "loading" }, status: IDLE_STATUS };
  const view = render(dialogOf());
  const input = screen.getByLabelText("Код из Telegram");
  const announcement = screen.getByText("Узнаем имя бота…", { selector: "[role=status]" });
  expect(input).toHaveFocus();
  fireEvent.change(input, { target: { value: "123" } });

  state.codeLogin = { bot: { kind: "failed", detail: "HTTP 503." }, status: IDLE_STATUS };
  view.rerender(dialogOf());
  expect(screen.getByRole("alert")).toHaveTextContent(
    "Не удалось узнать имя бота: HTTP 503. Повторить",
  );
  const retry = screen.getByRole("button", { name: "Повторить загрузку имени бота" });
  const field = retry.closest(".ai-code-bot-field");
  retry.focus();
  fireEvent.click(retry);
  expect(state.retryCodeBot).toHaveBeenCalledOnce();
  expect(field).toHaveFocus();

  state.codeLogin = { bot: BOT, status: IDLE_STATUS };
  view.rerender(dialogOf());
  expect(screen.getByText("@hse_notes_bot")).toBeInTheDocument();
  expect(announcement).toHaveTextContent("Имя бота: @hse_notes_bot");
  expect(input).toHaveValue("123");
});

it("shows nothing about the bot next to an accepted code", () => {
  state.codeLogin = { bot: { kind: "failed", detail: "HTTP 503" }, status: { kind: "ok" } };
  render(dialogOf());
  expect(screen.getByText("Готово, входим")).toBeInTheDocument();
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
});

it.each(["482 915", "482-915", "Код: 482 915"])(
  "accepts pasted %p and submits the 6 digits exactly once",
  (pasted) => {
    renderOpen();
    const input = screen.getByLabelText("Код из Telegram");

    fireEvent.paste(input, { clipboardData: { getData: () => pasted } });
    expect(input).toHaveValue("482915");
    expect(state.submitLoginCode).toHaveBeenCalledExactlyOnceWith("482915");

    // Repeated change with the same 6 digits does not trigger a second submission.
    fireEvent.change(input, { target: { value: "482915" } });
    expect(state.submitLoginCode).toHaveBeenCalledOnce();
  },
);

it("locks input while checking, shows wrong-code error, and clears it on next input", () => {
  const view = renderOpen({ kind: "checking" });
  const input = screen.getByLabelText("Код из Telegram");
  expect(input).toBeDisabled();
  expect(screen.getByText("Проверяем код…")).toBeInTheDocument();

  state.codeLogin = { bot: BOT, status: { kind: "invalid" } };
  view.rerender(dialogOf());
  expect(input).not.toBeDisabled();
  expect(input).toHaveAccessibleDescription(
    "Код не подошел или устарел. Отправь боту /start, придет новый",
  );

  fireEvent.change(input, { target: { value: "12345" } });
  expect(state.clearCodeLoginStatus).toHaveBeenCalledOnce();
});

it("shows rate-limit wait in Russian minutes and offers retry on network failure keeping digits", () => {
  const view = renderOpen({ kind: "rate_limited", minutes: 5 });
  const input = screen.getByLabelText("Код из Telegram");
  expect(input).toHaveAccessibleDescription("Слишком много попыток. Попробуй через 5 минут");

  state.codeLogin = { bot: BOT, status: { kind: "idle" } };
  view.rerender(dialogOf());
  fireEvent.change(input, { target: { value: "482915" } });
  expect(state.submitLoginCode).toHaveBeenCalledTimes(1);

  state.codeLogin = {
    bot: BOT,
    status: { kind: "network", detail: "Сервер недоступен." },
  };
  view.rerender(dialogOf());
  expect(input).toHaveValue("482915");
  expect(input).toHaveAccessibleDescription(
    "Не удалось проверить код: Сервер недоступен. Повторить",
  );

  fireEvent.click(screen.getByRole("button", { name: "Повторить проверку кода" }));
  expect(state.submitLoginCode).toHaveBeenCalledTimes(2);
  expect(state.submitLoginCode).toHaveBeenLastCalledWith("482915");
});

it("closes only the dialog on Esc without propagating the event to the chat panel", () => {
  const panelEscape = vi.fn();
  document.addEventListener("keydown", panelEscape);
  try {
    renderOpen();
    const dialog = screen.getByRole("dialog", { name: "Вход через Telegram" });
    fireEvent.keyDown(dialog, { key: "Escape" });
    expect(panelEscape).not.toHaveBeenCalled();
    fireEvent(dialog, new Event("cancel", { cancelable: true }));
    expect(state.closeCodeLogin).toHaveBeenCalledOnce();
  } finally {
    document.removeEventListener("keydown", panelEscape);
  }
});

it("starts a new code from digits typed at any position of a rejected one", () => {
  const view = renderOpen();
  const input = screen.getByLabelText<HTMLInputElement>("Код из Telegram");
  fireEvent.change(input, { target: { value: "123456" } });
  state.codeLogin = { bot: BOT, status: { kind: "invalid" } };
  view.rerender(dialogOf());

  fireEvent.change(input, { target: { value: "123456 " } });
  expect(state.clearCodeLoginStatus).not.toHaveBeenCalled();

  fireEvent.change(input, { target: { value: "7123456", selectionStart: 1, selectionEnd: 1 } });
  expect(input).toHaveValue("7");
});

it("waits for a browser check already on screen, then stays open during the next one", () => {
  state.turnstileOpen = true;
  const view = renderOpen();
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

  state.turnstileOpen = false;
  view.rerender(dialogOf());
  const input = screen.getByLabelText("Код из Telegram");
  fireEvent.change(input, { target: { value: "123" } });

  state.turnstileOpen = true;
  view.rerender(dialogOf());
  expect(screen.getByRole("dialog", { name: "Вход через Telegram" })).toBeInTheDocument();
  expect(input).toHaveValue("123");
});

it("keeps the content while the card fades out and starts empty when reopened", () => {
  vi.useFakeTimers();
  try {
    const view = renderOpen();
    const input = screen.getByLabelText("Код из Telegram");
    fireEvent.change(input, { target: { value: "123" } });

    state.codeLogin = null;
    view.rerender(dialogOf());
    expect(input).toBeInTheDocument();
    expect(input).toHaveValue("123");

    // Reopened before the fade has ended.
    state.codeLogin = { bot: BOT, status: IDLE_STATUS };
    view.rerender(dialogOf());
    expect(screen.getByLabelText("Код из Telegram")).toHaveValue("");

    state.codeLogin = null;
    view.rerender(dialogOf());
    act(() => {
      vi.runAllTimers();
    });
    expect(screen.queryByLabelText("Код из Telegram")).not.toBeInTheDocument();
  } finally {
    vi.useRealTimers();
  }
});
