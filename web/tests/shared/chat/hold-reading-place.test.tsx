import { act, render } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { setChatOpen, useIsChatOpen } from "#web/shared/chat/open-state.ts";
import { useRootOpenClassSync } from "#web/shared/chat/use-root-open-class.ts";

/** The page with the chat's class on its root, as the shell mounts it. */
const Page = () => {
  useRootOpenClassSync(useIsChatOpen());
  return null;
};

const frame = async () =>
  await new Promise((resolve) => {
    globalThis.requestAnimationFrame(resolve);
  });

const page = { isWide: true, top: 0 };
const scrollBy = vi.fn(({ top }: { readonly top: number }) => {
  page.top -= top;
});

beforeEach(() => {
  page.isWide = true;
  page.top = 300;
  document.body.innerHTML = '<main id="content"><p>Абзац, который читают</p></main>';
  const paragraph = document.querySelector("p");
  if (paragraph === null) {
    throw new Error("missing paragraph");
  }
  paragraph.getBoundingClientRect = () => new DOMRect(0, page.top, 600, 40);
  Object.assign(document, { elementFromPoint: () => paragraph });
  vi.stubGlobal("scrollY", 2000);
  vi.stubGlobal("scrollBy", scrollBy);
  // No on-screen keyboard here: the hook of the viewport does nothing.
  vi.stubGlobal("visualViewport", null);
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: query.includes("max-width") ? !page.isWide : page.isWide,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
});

afterEach(() => {
  // The reader takes over: nothing keeps aligning the page after the test.
  globalThis.dispatchEvent(new Event("wheel"));
  act(() => {
    setChatOpen(false);
  });
  globalThis.dispatchEvent(new Event("wheel"));
  Reflect.deleteProperty(document, "elementFromPoint");
  document.body.replaceChildren();
  scrollBy.mockClear();
  vi.unstubAllGlobals();
});

it("keeps the paragraph being read in its place when the open chat narrows the page", async () => {
  render(<Page />);
  act(() => {
    setChatOpen(true);
  });
  page.top = 520;
  await frame();
  await frame();
  expect(page.top).toBe(300);
});

it("does the same for a chat that was left open before the page loaded", async () => {
  // Open from the first render: nothing goes through `setChatOpen` after that.
  setChatOpen(true);
  render(<Page />);
  expect(document.documentElement.classList.contains("ai-open")).toBe(true);
  page.top = 520;
  await frame();
  await frame();
  expect(page.top).toBe(300);
});

it("leaves the page alone on a phone, where the panel covers it", async () => {
  page.isWide = false;
  render(<Page />);
  act(() => {
    setChatOpen(true);
  });
  page.top = 520;
  await frame();
  await frame();
  expect(scrollBy).not.toHaveBeenCalled();
});

it("holds the paragraph again on close after the reader has moved", async () => {
  setChatOpen(true);
  render(<Page />);
  await frame();
  await frame();
  globalThis.dispatchEvent(new Event("pointerdown"));
  act(() => {
    setChatOpen(false);
  });
  page.top = 80;
  await frame();
  await frame();
  expect(page.top).toBe(300);
});
