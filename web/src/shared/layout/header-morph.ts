/**
The header's change between the notes and the contests section. The layout switches to its final form at once
(`top-bar.tsx`); this is the motion drawn over it (FLIP): what stays (the ∞ mark, the theme button) travels
from where it was, what comes is faded in, what goes is a copy that fades where it stood. Only `transform`,
`opacity`, `filter` and `clip-path` are animated. Times are from the click, not from the page's arrival.
*/

export type MorphVariant = "a" | "b";
/** `enter` goes from the notes into the contests section, `leave` goes back. */
export type MorphDirection = "enter" | "leave";

export const EASE_OUT = "cubic-bezier(0.23, 1, 0.32, 1)";
export const EASE_SOFT = "cubic-bezier(0.22, 1, 0.36, 1)";
export const EASE_IN = "cubic-bezier(0.4, 0, 1, 1)";

export const CONTROL_NAMES = ["crumb", "tabs", "deadline", "account"] as const;
export type ControlName = (typeof CONTROL_NAMES)[number];

const CONTROL_FIRST_MS = 260;
const CONTROL_STEP_MS = 40;
const CONTROL_MS = 220;
/** A control that arrives within this long of the move still keeps to the move's schedule. */
const RECENT_MS = 1500;

const state: { section: number; started: number | undefined } = { section: 0, started: undefined };

/** The header started changing its mode now: the section's controls time themselves from this moment. */
export const markMorphStart = (now: number): void => {
  state.started = now;
  state.section = now;
};

/** The header was drawn in the section's form without a move (a direct visit): nothing animates in. */
export const markSectionSince = (now: number): void => {
  state.section = now;
};

export const isReduced = (): boolean =>
  typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Delay of a section control's entrance, ms; `undefined` when it must simply appear (no move, a direct visit). */
export const controlDelay = (name: ControlName, now: number): number | undefined => {
  if (isReduced()) {
    return undefined;
  }
  const order = CONTROL_NAMES.indexOf(name) * CONTROL_STEP_MS;
  const { section, started } = state;
  if (started !== undefined && now - started < RECENT_MS) {
    return Math.max(0, started + CONTROL_FIRST_MS - now) + order;
  }
  // Inside the section (a contest opened from the list): the same recipe, from now.
  return now - section > RECENT_MS ? order : undefined;
};

/** Once a move has run its course its end state is the element's own: the animation is dropped. */
export const dropWhenDone = (run: Animation): void => {
  run.addEventListener(
    "finish",
    () => {
      run.cancel();
    },
    { once: true },
  );
};

export const animateControl = (element: HTMLElement, delay: number): void => {
  dropWhenDone(
    element.animate(
      [
        { filter: "blur(2px)", opacity: 0, transform: "translateY(4px)" },
        { filter: "blur(0)", opacity: 1, transform: "none" },
      ],
      { delay, duration: CONTROL_MS, easing: EASE_OUT, fill: "backwards" },
    ),
  );
};
