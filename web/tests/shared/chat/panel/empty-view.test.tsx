import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { expect, it, vi } from "vitest";

import { ChatEmptyView } from "#web/shared/chat/panel/parts.tsx";

const { state } = vi.hoisted(() => ({
  state: {
    docContext: { course: "algebra", docId: "02_sep09_gauss_method" },
    quote: null,
    send: vi.fn(),
  },
}));
vi.mock("#web/shared/chat/session/context.tsx", () => ({ useChat: () => state }));

it("tells that selected text goes into the chat as a quote", () => {
  render(
    <MemoryRouter>
      <ChatEmptyView />
    </MemoryRouter>,
  );
  expect(
    screen.getByText("Выдели текст в материале, чтобы спросить о нём: он попадет в чат цитатой."),
  ).toBeInTheDocument();
});
