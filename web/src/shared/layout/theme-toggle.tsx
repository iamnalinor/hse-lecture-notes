import { useRef, useState } from "react";

import { MoonIcon, SunIcon } from "#web/shared/ui/icons.tsx";

import { setTheme, type Theme, useTheme } from "./theme.ts";

/** Soft edge as a share of the radius and timing, as in Telegram Android's `ThemeRevealView`. */
const SOFT_EDGE = 0.4;
const REVEAL_MS = 450;
/** Clicks closer than this to the last reveal switch at once: snapshots of the whole page in a row are heavy. */
const REST_MS = 400;
const EASE_IN_OUT_QUAD = "cubic-bezier(0.455, 0.03, 0.515, 0.955)";

type Point = { readonly x: number; readonly y: number };

const centerOf = (element: HTMLElement): Point => {
  const box = element.getBoundingClientRect();
  return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
};

/** Keyframes of a radial mask whose circle (with a soft rim) is centred on `origin`. */
const circle = ({ x, y }: Point, radius: number): Keyframe => ({
  maskPosition: `${String(x - radius)}px ${String(y - radius)}px`,
  maskSize: `${String(2 * radius)}px ${String(2 * radius)}px`,
});

/** To dark the new theme grows from the button; to light the old dark one shrinks into it. */
const reveal = async (
  transition: ViewTransition,
  origin: Point,
  isToDark: boolean,
): Promise<Animation> => {
  await transition.ready;
  const far = Math.max(
    Math.hypot(origin.x, origin.y),
    Math.hypot(innerWidth - origin.x, origin.y),
    Math.hypot(origin.x, innerHeight - origin.y),
    Math.hypot(innerWidth - origin.x, innerHeight - origin.y),
  );
  const frames = [circle(origin, 0), circle(origin, far / (1 - SOFT_EDGE))];
  return document.documentElement.animate(isToDark ? frames : frames.toReversed(), {
    duration: REVEAL_MS,
    easing: EASE_IN_OUT_QUAD,
    fill: "both",
    pseudoElement: isToDark ? "::view-transition-new(root)" : "::view-transition-old(root)",
  });
};

/** How it went: the reveal played, or the colors changed at once. */
const switchTheme = async (
  theme: Theme,
  origin: Point,
  isRested: boolean,
): Promise<"instant" | "revealed"> => {
  const update = () => {
    setTheme(theme);
  };
  if (
    !isRested ||
    typeof document.startViewTransition !== "function" ||
    matchMedia("(prefers-reduced-motion: reduce)").matches ||
    // The full-document snapshot intercepts pointer input until it finishes.
    document.querySelector("main .prose-notes") !== null
  ) {
    update();
    return "instant";
  }
  const root = document.documentElement;
  root.dataset["themeReveal"] = theme;
  try {
    const transition = document.startViewTransition(update);
    const [animation] = await Promise.allSettled([
      reveal(transition, origin, theme === "dark"),
      transition.updateCallbackDone,
      transition.finished,
    ]);
    // With `fill` it outlives its snapshot: the page would collect one more with every switch.
    if (animation.status === "fulfilled") {
      animation.value.cancel();
    }
  } catch {
    update();
  } finally {
    delete root.dataset["themeReveal"];
  }
  return "revealed";
};

export const ThemeToggle = () => {
  const theme = useTheme();
  const [isSwitching, setIsSwitching] = useState(false);
  const switchingRef = useRef(false);
  const lastRevealRef = useRef(-Infinity);
  const isDark = theme === "dark";
  const nextLabel = isDark ? "Светлая тема" : "Темная тема";
  const label = theme === undefined ? "Сменить тему" : nextLabel;
  return (
    <button
      aria-label={label}
      className="hit-44 relative flex size-10 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-rule bg-card text-ink hover:bg-wash"
      disabled={isSwitching}
      onClick={async (event) => {
        if (switchingRef.current) {
          return;
        }
        switchingRef.current = true;
        setIsSwitching(true);
        try {
          const isRested = performance.now() - lastRevealRef.current > REST_MS;
          const target = isDark ? "light" : "dark";
          const outcome = await switchTheme(target, centerOf(event.currentTarget), isRested);
          if (outcome === "revealed") {
            lastRevealRef.current = performance.now();
          }
        } finally {
          switchingRef.current = false;
          setIsSwitching(false);
        }
      }}
      type="button"
    >
      <span className="hidden dark:block">
        <SunIcon size={17} />
      </span>
      <span className="dark:hidden">
        <MoonIcon size={17} />
      </span>
    </button>
  );
};
