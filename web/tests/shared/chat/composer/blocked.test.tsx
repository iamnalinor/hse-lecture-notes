import { render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import { BottomCaption, BottomPlate } from "#web/shared/chat/composer/composer-plates.tsx";
import { ChatMessageView } from "#web/shared/chat/messages/message-view.tsx";
import { makeUserMsg } from "#web/shared/chat/stream/helpers.ts";

import { renderWithApp } from "../../../support/render.tsx";

vi.mock("#web/shared/chat/session/context.tsx", () => ({
  useChat: () => ({
    block: { code: "auth_required" },
    degraded: { active: false },
    draft: "Мой вопрос",
    quote: null,
    isLoginBusy: false,
    login: vi.fn(),
  }),
}));
it("asks for login without claiming a quota when no reset time is supplied", () => {
  render(<BottomPlate mode="login" />);
  expect(screen.getByText("Для отправки вопроса нужен вход")).toBeInTheDocument();
  expect(screen.queryByText(/исчерпан/u)).toBeNull();
  expect(screen.getByRole("button", { name: /Войти через Telegram/ })).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Попробовать снова" })).not.toBeInTheDocument();
});
it("shows the rejected question with an unsent label", () => {
  renderWithApp(
    <ChatMessageView
      canRetry={false}
      message={{
        ...makeUserMsg("Мой вопрос", null, { course: "", docId: "" }),
        unsent: { kind: "postponed", isResumable: true },
      }}
      onJumpToBlock={vi.fn()}
      onRetry={vi.fn()}
    />,
  );
  expect(screen.getByText("Мой вопрос")).toBeInTheDocument();
  expect(screen.getByText("Не отправлено")).toBeInTheDocument();
});
it("counts a full minute of the rate limit as 1:00", () => {
  render(<BottomCaption mode="composer" nowMs={0} rateRemainSec={60} />);
  expect(screen.getByText("1:00")).toHaveAttribute("datetime", "PT60S");
});
