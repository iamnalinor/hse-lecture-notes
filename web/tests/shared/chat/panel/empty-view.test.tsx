import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { beforeEach, expect, it, vi } from "vitest";

import { ChatEmptyView } from "#web/shared/chat/panel/parts.tsx";

const NOTES = { course: "algebra", docId: "02_sep09_gauss_method" };
const { state } = vi.hoisted(() => ({
  state: {
    block: null,
    docContext: { course: "", docId: "" },
    draft: "",
    quote: null,
    send: vi.fn(),
  },
}));
vi.mock("#web/shared/chat/session/context.tsx", () => ({ useChat: () => state }));

beforeEach(() => {
  Object.assign(state, { block: null, docContext: NOTES, draft: "" });
});

const view = () =>
  render(
    <MemoryRouter>
      <ChatEmptyView />
    </MemoryRouter>,
  );
const HINT = "Выдели текст в материале, чтобы спросить о нём: он попадет в чат цитатой.";
const suggestions = () => document.querySelectorAll(".ai-sugg button");

it("tells that selected text goes into the chat as a quote", () => {
  view();
  expect(screen.getByText(HINT)).toBeInTheDocument();
});

it("does not offer to quote a syllabus", () => {
  state.docContext = { course: "programs", docId: "algebra" };
  view();
  expect(screen.queryByText(HINT)).not.toBeInTheDocument();
});

it("offers suggestions only while nothing is typed: a suggestion would replace it", () => {
  const { unmount } = view();
  expect(suggestions()).not.toHaveLength(0);
  unmount();
  state.draft = "Мой вопрос";
  view();
  expect(suggestions()).toHaveLength(0);
});

it("disables suggested questions during a rate limit", () => {
  Object.assign(state, { block: { code: "rate_limited", retryAfterSec: 60 } });
  view();
  expect(suggestions().item(0)).toBeDisabled();
});
