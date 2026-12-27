import { render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { failureDetail } from "#web/domain/failure.ts";
import { ChatLoadError, threadLoadFailure } from "#web/shared/chat/shell/chat-load-error.tsx";

afterEach(() => {
  vi.restoreAllMocks();
});

const show = (error: Error) => {
  render(
    <ChatLoadError
      detail={failureDetail(error)}
      failure={threadLoadFailure(error)}
      onRetry={vi.fn()}
    />,
  );
  return screen.getByRole("alert");
};

it("gives the answer of the server as the reason, not the connection", () => {
  const alert = show(new Error("Беседа не найдена."));
  expect(alert).toHaveTextContent("Беседа не найдена.");
  expect(alert).not.toHaveTextContent("подключение");
});

it("asks to check the connection when no answer came, with the browser's reason", () => {
  const alert = show(new TypeError("Failed to fetch"));
  expect(alert).toHaveTextContent("Проверь подключение и попробуй еще раз");
  expect(alert).toHaveTextContent("Failed to fetch");
});

it("says only that there is no network when the browser is offline", () => {
  vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
  const alert = show(new TypeError("Failed to fetch"));
  expect(alert).toHaveTextContent("Нет сети. Чат откроется, когда связь вернется");
  expect(alert).not.toHaveTextContent("Failed to fetch");
});
