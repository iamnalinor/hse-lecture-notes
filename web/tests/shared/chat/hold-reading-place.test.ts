import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { setChatOpen } from "#web/shared/chat/open-state.ts";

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
  vi.stubGlobal("matchMedia", () => ({ matches: page.isWide }));
});

afterEach(() => {
  // The reader takes over: nothing keeps aligning the page after the test.
  globalThis.dispatchEvent(new Event("wheel"));
  setChatOpen(false);
  globalThis.dispatchEvent(new Event("wheel"));
  Reflect.deleteProperty(document, "elementFromPoint");
  document.body.replaceChildren();
  scrollBy.mockClear();
  vi.unstubAllGlobals();
});

it("keeps the paragraph being read in its place when the open chat narrows the page", async () => {
  setChatOpen(true);
  page.top = 520;
  await frame();
  await frame();
  expect(page.top).toBe(300);
});

it("leaves the page alone on a phone, where the panel covers it", async () => {
  page.isWide = false;
  setChatOpen(true);
  page.top = 520;
  await frame();
  await frame();
  expect(scrollBy).not.toHaveBeenCalled();
});
