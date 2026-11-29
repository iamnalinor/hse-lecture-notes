import { screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import { ChatMessageView } from "#web/shared/chat/messages/message-view.tsx";
import { makeAssistantMsg } from "#web/shared/chat/stream/helpers.ts";

import { renderWithApp } from "../../../support/render.tsx";

const showError = (errorMessage: null | string, runId: null | string) => {
  renderWithApp(
    <ChatMessageView
      canRetry
      message={{
        ...makeAssistantMsg({ course: "", docId: "" }),
        id: "a",
        status: "error",
        errorMessage,
        runId,
      }}
      onJumpToBlock={vi.fn()}
      onRetry={vi.fn()}
      threadId="thr_QyKvgQ9Pdbjb5L-g"
    />,
  );
};

it("names the chat and the run of a failed answer so the failure can be traced", () => {
  showError("Сервис модели вернул ошибку (HTTP 429). Код: upstream_error.", "run_9Qz9zV2JF_FxIQuF");
  const ids = screen.getByText(/thr_QyKvgQ9Pdbjb5L-g/u);
  expect(ids).toHaveTextContent("Чат thr_QyKvgQ9Pdbjb5L-g · запуск run_9Qz9zV2JF_FxIQuF");
});

it("does not tell the user to retry next to the retry button", () => {
  showError(null, null);
  expect(screen.getByRole("button", { name: "Повторить" })).toBeInTheDocument();
  expect(document.body).not.toHaveTextContent(/попробуй/iu);
  expect(document.body).toHaveTextContent("Чат thr_QyKvgQ9Pdbjb5L-g");
});
