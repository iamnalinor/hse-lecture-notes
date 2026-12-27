import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { SLOGANS } from "#web/domain/slogans.ts";
import { forgetSloganForTests, RotatingSlogan } from "#web/features/home/rotating-slogan.tsx";

const HOLD_MS = 10_000;
const WORDS_GAP_MS = 220;
const FADE_MS = 650;

const FIRST = /^Конспекты\sлекций,\sкоторые\sинтересно\sчитать$/u;
/** With a constant Math.random the shuffled round keeps its order, so the second slogan comes next. */
const SECOND = /^Читай\sконспект,\sа\sне\sфотографии\sдоски$/u;

const states = (container: HTMLElement) =>
  Array.from(
    container.querySelectorAll<HTMLElement>("[data-state]"),
    (layer) => layer.dataset["state"],
  );

const setHidden = (isHidden: boolean) => {
  vi.spyOn(document, "hidden", "get").mockReturnValue(isHidden);
  act(() => {
    document.dispatchEvent(new Event("visibilitychange"));
  });
};

const stubReducedMotion = (isReduced: boolean) => {
  vi.stubGlobal("matchMedia", () => ({ matches: isReduced }));
};

const elapse = (ms: number) => {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
};

/**
Focuses the button the way the keyboard does. jsdom does not know `:focus-visible`, so the test pretends that
the focus of the button came from the keyboard.
*/
const focusFromKeyboard = (button: HTMLElement) => {
  vi.spyOn(button, "matches").mockImplementation(
    (selector) => selector === ":focus-visible" && document.activeElement === button,
  );
  act(() => {
    button.focus();
  });
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(Math, "random").mockReturnValue(0);
  stubReducedMotion(false);
});

afterEach(() => {
  forgetSloganForTests();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("RotatingSlogan", () => {
  it("shows the first slogan on load: one h1, one visible layer, no transition", () => {
    const { container } = render(<RotatingSlogan />);
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    expect(screen.getByRole("heading", { level: 1 })).toHaveAccessibleName(FIRST);
    const layers = states(container);
    expect(layers.filter((state) => state === "on")).toHaveLength(1);
    expect(layers.filter((state) => state === "off")).toHaveLength(0);
    expect(container.querySelectorAll(".slogan-layer[aria-hidden=true]")).toHaveLength(
      layers.length - 1,
    );
  });

  it("holds the default slogan only in a server render", () => {
    const html = renderToStaticMarkup(<RotatingSlogan />);
    expect(html).toContain('data-state="on"');
    expect(html).toContain("которые");
    expect(html.match(/slogan-layer/gu)).toHaveLength(1);
    const otherParts = SLOGANS[1] ?? [];
    for (const [text] of otherParts) {
      expect(html).not.toContain(text.trim());
    }
  });

  it("mounts the other layers only after the first paint", async () => {
    vi.resetModules();
    const { RotatingSlogan: Fresh } = await import("#web/features/home/rotating-slogan.tsx");
    const { container } = render(<Fresh />);
    expect(container.querySelectorAll(".slogan-layer")).toHaveLength(1);
    expect(screen.getByRole("heading", { level: 1 })).toHaveAccessibleName(FIRST);
    elapse(0);
    expect(container.querySelectorAll(".slogan-layer")).toHaveLength(SLOGANS.length);
    expect(screen.getByRole("heading", { level: 1 })).toHaveAccessibleName(FIRST);
  });

  it("changes the heading after HOLD_MS: the old words leave, then the new ones come in", () => {
    const { container } = render(<RotatingSlogan />);
    elapse(HOLD_MS - 1);
    expect(screen.getByRole("heading", { level: 1 })).toHaveAccessibleName(FIRST);

    elapse(1);
    expect(states(container).filter((state) => state === "off")).toHaveLength(1);
    expect(states(container)).not.toContain("on");

    elapse(WORDS_GAP_MS);
    expect(screen.getByRole("heading", { level: 1 })).toHaveAccessibleName(SECOND);
    expect(states(container).filter((state) => state === "on")).toHaveLength(1);
    expect(states(container)).not.toContain("off");
  });

  it("cross-fades in fade mode: the new slogan is on while the old one is still off", () => {
    const { container } = render(<RotatingSlogan effect="fade" />);
    elapse(HOLD_MS);
    expect(states(container).filter((state) => state === "on")).toHaveLength(1);
    expect(states(container).filter((state) => state === "off")).toHaveLength(1);
    expect(screen.getByRole("heading", { level: 1 })).toHaveAccessibleName(SECOND);

    elapse(FADE_MS);
    expect(states(container)).not.toContain("off");
  });

  it("does not change while the tab is hidden and goes on when it is shown again", () => {
    render(<RotatingSlogan />);
    setHidden(true);
    elapse(3 * HOLD_MS);
    expect(screen.getByRole("heading", { level: 1 })).toHaveAccessibleName(FIRST);

    setHidden(false);
    elapse(HOLD_MS + WORDS_GAP_MS);
    expect(screen.getByRole("heading", { level: 1 })).toHaveAccessibleName(SECOND);
  });

  it("pauses while the mouse is over the slogan", () => {
    const { container } = render(<RotatingSlogan />);
    const root = container.firstElementChild;
    if (root === null) {
      throw new Error("no slogan");
    }
    fireEvent.pointerEnter(root, { pointerType: "mouse" });
    elapse(3 * HOLD_MS);
    expect(screen.getByRole("heading", { level: 1 })).toHaveAccessibleName(FIRST);

    fireEvent.pointerLeave(root, { pointerType: "mouse" });
    elapse(HOLD_MS + WORDS_GAP_MS);
    expect(screen.getByRole("heading", { level: 1 })).toHaveAccessibleName(SECOND);
  });

  it.each([
    {
      end: "blur",
      first: "pointerLeave",
      name: "the pointer leaves while the button is still focused",
    },
    { end: "pointerLeave", first: "blur", name: "focus leaves while the pointer is still over" },
  ] as const)("keeps the pause when $name, until both are gone", ({ end, first }) => {
    const { container } = render(<RotatingSlogan />);
    const root = container.firstElementChild;
    if (root === null) {
      throw new Error("no slogan");
    }
    const button = screen.getByRole("button", { name: "Следующий слоган" });
    focusFromKeyboard(button);
    expect(button).toHaveFocus();
    fireEvent.pointerEnter(root, { pointerType: "mouse" });
    const leaving = {
      blur: () => {
        act(() => {
          button.blur();
        });
      },
      pointerLeave: () => {
        fireEvent.pointerLeave(root, { pointerType: "mouse" });
      },
    };

    leaving[first]();
    elapse(3 * HOLD_MS);
    expect(screen.getByRole("heading", { level: 1 })).toHaveAccessibleName(FIRST);

    leaving[end]();
    elapse(HOLD_MS + WORDS_GAP_MS);
    expect(screen.getByRole("heading", { level: 1 })).toHaveAccessibleName(SECOND);
  });

  it("switches on click; a click in the middle of a transition is ignored", () => {
    render(<RotatingSlogan />);
    const button = screen.getByRole("button", { name: "Следующий слоган" });
    fireEvent.click(button);
    fireEvent.click(button);
    elapse(WORDS_GAP_MS);
    expect(screen.getByRole("heading", { level: 1 })).toHaveAccessibleName(SECOND);
  });

  it("switches from the keyboard", async () => {
    vi.useRealTimers();
    render(<RotatingSlogan />);
    await userEvent.tab();
    expect(screen.getByRole("button", { name: "Следующий слоган" })).toHaveFocus();
    await userEvent.keyboard("{Enter}");
    await waitFor(() => {
      expect(screen.getByRole("heading", { level: 1 })).toHaveAccessibleName(SECOND);
    });
  });

  it("stays still in a tab opened in the background", () => {
    vi.spyOn(document, "hidden", "get").mockReturnValue(true);
    render(<RotatingSlogan />);
    elapse(3 * HOLD_MS);
    expect(screen.getByRole("heading", { level: 1 })).toHaveAccessibleName(FIRST);
  });

  it("swaps instantly with prefers-reduced-motion", () => {
    stubReducedMotion(true);
    const { container } = render(<RotatingSlogan />);
    elapse(HOLD_MS);
    expect(screen.getByRole("heading", { level: 1 })).toHaveAccessibleName(SECOND);
    expect(states(container).filter((state) => state === "on")).toHaveLength(1);
    expect(states(container)).not.toContain("off");
  });

  it("shows the last slogan again when the home page is visited again", () => {
    const first = render(<RotatingSlogan />);
    elapse(HOLD_MS + WORDS_GAP_MS);
    expect(screen.getByRole("heading", { level: 1 })).toHaveAccessibleName(SECOND);
    first.unmount();
    const { container } = render(<RotatingSlogan />);
    expect(screen.getByRole("heading", { level: 1 })).toHaveAccessibleName(SECOND);
    expect(states(container).filter((state) => state === "off")).toHaveLength(0);
  });

  it("never repeats a slogan twice in a row", () => {
    vi.mocked(Math.random).mockRestore();
    const { container } = render(<RotatingSlogan />);
    const shown = () => container.querySelector("[data-state=on]")?.textContent;
    let previous = shown();
    for (let i = 0; i < 40; i++) {
      elapse(HOLD_MS);
      elapse(WORDS_GAP_MS);
      const layer = shown();
      expect(layer).toBeTruthy();
      expect(layer).not.toBe(previous);
      previous = layer;
    }
  });
});
