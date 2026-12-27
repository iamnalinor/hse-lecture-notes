import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { forgetShownThreads, setShownThread } from "#web/shared/chat/session/shown-threads.ts";
import { ChatShell } from "#web/shared/chat/shell/chat-shell.tsx";

beforeEach(() => {
  vi.stubGlobal("matchMedia", () => ({
    addEventListener: vi.fn(),
    matches: false,
    removeEventListener: vi.fn(),
  }));
});
afterEach(() => {
  cleanup();
  forgetShownThreads();
  vi.unstubAllGlobals();
});

const skeletonAt = (path: string) => {
  render(
    <MemoryRouter initialEntries={[path]}>
      <ChatShell load={{ status: "loading" }} />
    </MemoryRouter>,
  );
  const skeleton = screen.getByRole("status");
  return {
    hasHint: skeleton.querySelector(".ai-sk-hint") !== null,
    isNewChat: skeleton.querySelector(".ai-sk-new") !== null,
  };
};

it("draws the screen of a new chat, with the hint only on a document", () => {
  expect(skeletonAt("/")).toEqual({ hasHint: false, isNewChat: true });
  cleanup();
  expect(skeletonAt("/algebra/theory")).toEqual({ hasHint: true, isNewChat: true });
});

it("draws messages when a thread comes back", () => {
  setShownThread("guest", null);
  expect(skeletonAt("/").isNewChat).toBe(true);
  cleanup();
  setShownThread("guest", "thread-1");
  expect(skeletonAt("/").isNewChat).toBe(false);
});
