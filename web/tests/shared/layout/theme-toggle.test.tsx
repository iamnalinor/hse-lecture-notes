import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";

import { ThemeToggle } from "#web/shared/layout/theme-toggle.tsx";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  Reflect.deleteProperty(document, "startViewTransition");
  // jsdom has no `animate`: a stub must not reach the next test.
  Reflect.deleteProperty(document.documentElement, "animate");
  localStorage.clear();
  delete document.documentElement.dataset["theme"];
});

test("reduced motion changes and persists the theme without starting an animation", () => {
  vi.stubGlobal("matchMedia", () => ({ matches: true }));
  const start = vi.fn();
  Object.defineProperty(document, "startViewTransition", { value: start, configurable: true });
  render(<ThemeToggle />);
  fireEvent.click(screen.getByRole("button", { name: "Темная тема" }));
  expect(document.documentElement.dataset["theme"]).toBe("dark");
  expect(localStorage.getItem("theme")).toBe("dark");
  expect(start).not.toHaveBeenCalled();
});

test("a touch screen gets the reveal too: only reduced motion turns it off", () => {
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: query.includes("pointer: coarse") }));
  const start = vi.fn((update: () => void) => {
    update();
    return {
      finished: Promise.resolve(),
      ready: Promise.resolve(),
      updateCallbackDone: Promise.resolve(),
    };
  });
  Object.defineProperty(document, "startViewTransition", { value: start, configurable: true });
  render(<ThemeToggle />);
  fireEvent.click(screen.getByRole("button", { name: "Темная тема" }));
  expect(start).toHaveBeenCalledOnce();
});

test("animated switch updates the theme and unlocks the button when it finishes", async () => {
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
  const start = vi.fn((update: () => void) => {
    update();
    return { finished: Promise.resolve(), ready: Promise.resolve() };
  });
  Object.defineProperty(document, "startViewTransition", { value: start, configurable: true });
  render(<ThemeToggle />);
  fireEvent.click(screen.getByRole("button", { name: "Темная тема" }));
  expect(start).toHaveBeenCalledOnce();
  expect(localStorage.getItem("theme")).toBe("dark");
  await waitFor(() => {
    expect(screen.getByRole("button", { name: "Светлая тема" })).toBeEnabled();
  });
});

test("browsers without View Transitions still switch themes", async () => {
  render(<ThemeToggle />);
  fireEvent.click(screen.getByRole("button", { name: "Темная тема" }));
  expect(document.documentElement.dataset["theme"]).toBe("dark");
  await waitFor(() => {
    expect(screen.getByRole("button", { name: "Светлая тема" })).toBeEnabled();
  });
});

test("a browser that cannot start the transition still switches themes", async () => {
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
  Object.defineProperty(document, "startViewTransition", {
    configurable: true,
    value: () => {
      throw new Error("View transition unavailable");
    },
  });
  render(<ThemeToggle />);
  fireEvent.click(screen.getByRole("button", { name: "Темная тема" }));
  expect(await screen.findByRole("button", { name: "Светлая тема" })).toBeEnabled();
  expect(document.documentElement.dataset["themeReveal"]).toBeUndefined();
});

test("a skipped snapshot still saves the theme and unlocks its button", async () => {
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
  const start = vi.fn((update: () => void) => {
    update();
    return { ready: Promise.reject(new Error("Snapshot skipped")), finished: Promise.resolve() };
  });
  Object.defineProperty(document, "startViewTransition", { value: start, configurable: true });
  render(<ThemeToggle />);
  fireEvent.click(screen.getByRole("button", { name: "Темная тема" }));
  await waitFor(() => {
    expect(screen.getByRole("button", { name: "Светлая тема" })).toBeEnabled();
  });
  expect(localStorage.getItem("theme")).toBe("dark");
});

const stubReveal = () => {
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
  const start = vi.fn((update: () => void) => {
    update();
    return { finished: Promise.resolve(), ready: Promise.resolve() };
  });
  Object.defineProperty(document, "startViewTransition", { value: start, configurable: true });
  const cancel = vi.fn();
  const animate = vi.fn(() => ({ cancel, finished: Promise.resolve() }));
  Object.defineProperty(document.documentElement, "animate", {
    value: animate,
    configurable: true,
  });
  return { animate, cancel };
};

const firstAnimation = (animate: ReturnType<typeof stubReveal>["animate"]) => {
  const call = animate.mock.calls[0] as unknown as [Keyframe[], KeyframeAnimationOptions];
  return { keyframes: call[0], options: call[1] };
};

test("to dark, the new theme grows from the button as a soft circle (Telegram Android)", async () => {
  const { animate } = stubReveal();
  render(<ThemeToggle />);
  const button = screen.getByRole("button", { name: "Темная тема" });
  vi.spyOn(button, "getBoundingClientRect").mockReturnValue(new DOMRect(100, 20, 40, 40));
  fireEvent.click(button);
  await waitFor(() => {
    expect(animate).toHaveBeenCalledOnce();
  });
  const { keyframes, options } = firstAnimation(animate);
  expect(options).toMatchObject({ duration: 450, pseudoElement: "::view-transition-new(root)" });
  expect(keyframes[0]).toMatchObject({ maskSize: "0px 0px", maskPosition: "120px 40px" });
  expect(document.documentElement.dataset["themeReveal"]).toBeUndefined();
});

test("the reveal plays with the chat open", async () => {
  const { animate } = stubReveal();
  render(
    <>
      <ThemeToggle />
      <aside id="ai-panel" />
    </>,
  );
  fireEvent.click(screen.getByRole("button", { name: "Темная тема" }));
  await waitFor(() => {
    expect(animate).toHaveBeenCalledOnce();
  });
});

test("a click right after a reveal switches at once, and no finished animation is left behind", async () => {
  const { animate, cancel } = stubReveal();
  render(<ThemeToggle />);
  fireEvent.click(screen.getByRole("button", { name: "Темная тема" }));
  await waitFor(() => {
    expect(cancel).toHaveBeenCalledOnce();
  });
  fireEvent.click(screen.getByRole("button", { name: "Светлая тема" }));
  expect(document.documentElement.dataset["theme"]).toBe("light");
  expect(animate).toHaveBeenCalledOnce();
});

test("a click during a reveal cuts it short, and the late update keeps the last choice", async () => {
  stubReveal();
  const skipTransition = vi.fn();
  const { promise, resolve } = Promise.withResolvers<undefined>();
  const start = vi.fn((_update: () => void) => ({
    finished: promise,
    ready: promise,
    skipTransition,
  }));
  Object.defineProperty(document, "startViewTransition", { value: start, configurable: true });
  render(<ThemeToggle />);
  const button = screen.getByRole("button");
  fireEvent.click(button);
  fireEvent.click(button);
  expect(skipTransition).toHaveBeenCalledOnce();
  expect(document.documentElement.dataset["theme"]).toBe("light");
  start.mock.calls[0]?.[0]();
  expect(document.documentElement.dataset["theme"]).toBe("light");
  // the snapshot covers the button: the browser sends the click to the root
  vi.spyOn(button, "getBoundingClientRect").mockReturnValue(new DOMRect(100, 10, 40, 40));
  fireEvent.click(document.documentElement, { clientX: 97, clientY: 30 });
  expect(document.documentElement.dataset["theme"]).toBe("light");
  fireEvent.click(document.documentElement, { clientX: 98, clientY: 30 });
  expect(document.documentElement.dataset["theme"]).toBe("dark");
  expect(start).toHaveBeenCalledOnce();
  resolve(undefined);
  await waitFor(() => {
    expect(document.documentElement.dataset["themeReveal"]).toBeUndefined();
  });
  fireEvent.click(document.documentElement, { clientX: 98, clientY: 30 });
  expect(document.documentElement.dataset["theme"]).toBe("dark");
});

test("to light, the old dark snapshot shrinks into the button", async () => {
  document.documentElement.dataset["theme"] = "dark";
  localStorage.setItem("theme", "dark");
  const { animate } = stubReveal();
  render(<ThemeToggle />);
  fireEvent.click(screen.getByRole("button", { name: "Светлая тема" }));
  await waitFor(() => {
    expect(animate).toHaveBeenCalledOnce();
  });
  const { keyframes, options } = firstAnimation(animate);
  expect(options).toMatchObject({ pseudoElement: "::view-transition-old(root)" });
  expect(keyframes.at(-1)).toMatchObject({ maskSize: "0px 0px" });
});
