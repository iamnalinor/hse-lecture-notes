import { useRef } from "react";

import { MoonIcon, SunIcon } from "#web/shared/ui/icons.tsx";

import { setTheme, type Theme, useTheme } from "./theme.ts";

/** Soft edge as a share of the radius and timing, as in Telegram Android's `ThemeRevealView`. */
const SOFT_EDGE = 0.4;
const REVEAL_MS = 450;
/** Clicks closer than this switch at once: snapshots of the whole page in a row are heavy. */
const REST_MS = 850;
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

const opposite = (theme: Theme | undefined): Theme => (theme === "dark" ? "light" : "dark");

const canReveal = (): boolean =>
  typeof document.startViewTransition === "function" &&
  !matchMedia("(prefers-reduced-motion: reduce)").matches &&
  // The full-document snapshot intercepts pointer input until it finishes.
  document.querySelector("main .prose-notes") === null;

const startReveal = (theme: Theme, update: () => void): undefined | ViewTransition => {
  const root = document.documentElement;
  root.dataset["themeReveal"] = theme;
  try {
    return document.startViewTransition(update);
  } catch {
    delete root.dataset["themeReveal"];
    return undefined;
  }
};

const playReveal = async (
  transition: ViewTransition,
  origin: Point,
  isToDark: boolean,
): Promise<void> => {
  const [animation] = await Promise.allSettled([
    reveal(transition, origin, isToDark),
    transition.updateCallbackDone,
    transition.finished,
  ]);
  // With `fill` it outlives its snapshot: the page would collect one more with every switch.
  if (animation.status === "fulfilled") {
    animation.value.cancel();
  }
  delete document.documentElement.dataset["themeReveal"];
};

/** `hit-44` takes clicks this far outside of the button. */
const HIT_MARGIN = 2;

/** While the snapshot lies over the page, a click on the button lands on the root: hand it over. */
const passClicksTo = (button: HTMLElement): (() => void) => {
  const root = document.documentElement;
  const onClick = ({ clientX, clientY, target }: MouseEvent): void => {
    const { bottom, left, right, top } = button.getBoundingClientRect();
    const isInside =
      clientX >= left - HIT_MARGIN &&
      clientX <= right + HIT_MARGIN &&
      clientY >= top - HIT_MARGIN &&
      clientY <= bottom + HIT_MARGIN;
    if (target === root && isInside) {
      button.click();
    }
  };
  root.addEventListener("click", onClick);
  return () => {
    root.removeEventListener("click", onClick);
  };
};

/** One click, one switch: a click during a reveal cuts it short, and one soon after another plays none. */
const useSwitchTheme = (theme: Theme | undefined) => {
  const runningRef = useRef<ViewTransition>(undefined);
  // The theme of the last click: a transition takes its snapshot, and calls the update, later.
  const chosenRef = useRef<Theme>("light");
  const lastClickRef = useRef(-Infinity);

  const begin = (isRested: boolean): undefined | ViewTransition =>
    isRested && canReveal()
      ? startReveal(chosenRef.current, () => {
          setTheme(chosenRef.current);
        })
      : undefined;

  return async (button: HTMLElement): Promise<void> => {
    const now = performance.now();
    const isRested = now - lastClickRef.current > REST_MS;
    lastClickRef.current = now;
    const running = runningRef.current;
    chosenRef.current = opposite(running === undefined ? theme : chosenRef.current);
    running?.skipTransition();
    const started = running === undefined ? begin(isRested) : undefined;
    if (started === undefined) {
      setTheme(chosenRef.current);
      return;
    }
    runningRef.current = started;
    const stopPassing = passClicksTo(button);
    await playReveal(started, centerOf(button), chosenRef.current === "dark");
    stopPassing();
    runningRef.current = undefined;
  };
};

export const ThemeToggle = () => {
  const theme = useTheme();
  const switchTheme = useSwitchTheme(theme);
  const nextLabel = theme === "dark" ? "Светлая тема" : "Темная тема";
  const label = theme === undefined ? "Сменить тему" : nextLabel;
  return (
    <button
      aria-label={label}
      className="hit-44 relative flex size-10 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-rule bg-card text-ink hover:bg-wash"
      onClick={async (event) => {
        await switchTheme(event.currentTarget);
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
