import {
  dropWhenDone,
  EASE_IN,
  EASE_OUT,
  EASE_SOFT,
  isReduced,
  type MorphDirection,
  type MorphVariant,
} from "./header-morph.ts";
import { byName, type Ghost, ghostLayer, type MorphShot } from "./header-shot.ts";

type Timing = { readonly delay: number; readonly duration: number };

/** An element from where it was (`first`) to where the layout now puts it: the ∞, the theme button, the BJ mark of variant B. */
const flip = (element: HTMLElement, first: DOMRect, timing: Timing): void => {
  const last = element.getBoundingClientRect();
  if (last.width === 0) {
    return;
  }
  const move = `translate(${String(first.left - last.left)}px, ${String(first.top - last.top)}px) scale(${String(first.width / last.width)})`;
  Object.assign(element.style, { transformOrigin: "0 0" });
  dropWhenDone(
    element.animate([{ transform: move }, { transform: "none" }], {
      ...timing,
      easing: EASE_OUT,
      fill: "backwards",
    }),
  );
};

const appear = (
  element: HTMLElement | undefined,
  frames: Keyframe[],
  timing: Timing & { readonly easing: string },
): void => {
  if (element !== undefined) {
    dropWhenDone(element.animate(frames, { ...timing, fill: "backwards" }));
  }
};

const FADE_IN: Keyframe[] = [
  { filter: "blur(2px)", opacity: 0 },
  { filter: "blur(0)", opacity: 1 },
];
const CLIP_OPEN: Keyframe[] = [
  { clipPath: "inset(0 100% 0 0)", opacity: 0 },
  { clipPath: "inset(0 0 0 0)", opacity: 1 },
];

type Plan = Timing & { readonly easing: string; readonly frames: Keyframe[] };

/** A copy of what goes plays `plan` in the ghost layer and is removed at its end. */
const leaveAs = (ghost: Ghost, layer: HTMLElement, plan: Plan): void => {
  const { frames, ...timing } = plan;
  layer.append(ghost.clone);
  const run = ghost.clone.animate(frames, { ...timing, fill: "both" });
  const remove = (): void => {
    ghost.clone.remove();
  };
  run.addEventListener("finish", remove, { once: true });
  run.addEventListener("cancel", remove, { once: true });
};

const clipAway = (ghost: Ghost): Keyframe[] => [
  { clipPath: "inset(0 0 0 0)", opacity: ghost.opacity },
  { clipPath: "inset(0 100% 0 0)", opacity: 0 },
];

/** The BJ mark goes back under the ∞ (which grows to its size on the way) and is out for the last 80 ms. */
const slideUnder = (ghost: Ghost, layer: HTMLElement, logo: DOMRect): void => {
  const to = `translate(${String(logo.left - ghost.rect.left)}px, ${String(logo.top - ghost.rect.top)}px) scale(${String(logo.width / ghost.rect.width)})`;
  Object.assign(ghost.clone.style, { transformOrigin: "0 0" });
  leaveAs(ghost, layer, {
    delay: 60,
    duration: 380,
    easing: EASE_OUT,
    frames: [
      { opacity: ghost.opacity, transform: "none" },
      { offset: 0.79, opacity: ghost.opacity, transform: to },
      { opacity: 0, transform: to },
    ],
  });
};

const shrinkAway = (ghost: Ghost, layer: HTMLElement): void => {
  Object.assign(ghost.clone.style, { transformOrigin: "left center" });
  leaveAs(ghost, layer, {
    delay: 0,
    duration: 140,
    easing: EASE_IN,
    frames: [
      { filter: "blur(0)", opacity: ghost.opacity, transform: "scale(1)" },
      { filter: "blur(4px)", opacity: 0, transform: "scale(0.8)" },
    ],
  });
};

type GhostContext = {
  readonly layer: HTMLElement;
  readonly logo: DOMRect | undefined;
  readonly variant: MorphVariant;
};

const playGhost = (ghost: Ghost, { layer, logo, variant }: GhostContext): void => {
  const quick = { delay: 0, easing: EASE_IN };
  switch (ghost.name) {
    case "site-name": {
      leaveAs(ghost, layer, { ...quick, duration: 160, frames: clipAway(ghost) });
      break;
    }
    case "bj-word": {
      leaveAs(ghost, layer, { ...quick, duration: 140, frames: clipAway(ghost) });
      break;
    }
    case "slash": {
      const frames = [{ opacity: ghost.opacity }, { opacity: 0 }];
      leaveAs(ghost, layer, { ...quick, duration: 100, frames });
      break;
    }
    case "bj-mark": {
      if (variant === "b" && logo !== undefined) {
        slideUnder(ghost, layer, logo);
      } else {
        shrinkAway(ghost, layer);
      }
      break;
    }
    default: {
      const frames = [
        { filter: "blur(0)", opacity: ghost.opacity },
        { filter: "blur(2px)", opacity: 0 },
      ];
      leaveAs(ghost, layer, { ...quick, duration: 120, frames });
    }
  }
};

const flipPersistent = (header: HTMLElement, shot: MorphShot, timing: Timing): void => {
  for (const name of ["logo", "theme"]) {
    const element = byName(header, name)[0];
    const first = shot.rects.get(name);
    if (element !== undefined && first !== undefined) {
      flip(element, first, timing);
    }
  }
};

const playMarkIn = (header: HTMLElement, shot: MorphShot, variant: MorphVariant): void => {
  const [mark] = byName(header, "bj-mark");
  if (mark === undefined) {
    return;
  }
  const firstLogo = shot.rects.get("logo");
  if (variant === "b" && firstLogo !== undefined) {
    // Starts exactly under the ∞ and comes out from beneath it.
    flip(mark, firstLogo, { delay: 0, duration: 420 });
    return;
  }
  Object.assign(mark.style, { transformOrigin: "left center" });
  appear(
    mark,
    [
      { filter: "blur(4px)", opacity: 0, transform: "scale(0.8)" },
      { filter: "blur(0)", opacity: 1, transform: "scale(1)" },
    ],
    { delay: 160, duration: 220, easing: EASE_SOFT },
  );
};

const playEnter = (header: HTMLElement, shot: MorphShot, variant: MorphVariant): void => {
  const isB = variant === "b";
  flipPersistent(header, shot, { delay: 0, duration: isB ? 420 : 400 });
  appear(byName(header, "slash")[0], [{ opacity: 0 }, { opacity: 1 }], {
    delay: isB ? 260 : 140,
    duration: 120,
    easing: EASE_OUT,
  });
  playMarkIn(header, shot, variant);
  appear(
    byName(header, "bj-word")[0],
    [{ clipPath: "inset(0 100% 0 0)" }, { clipPath: "inset(0 0 0 0)" }],
    { delay: isB ? 300 : 220, duration: 260, easing: EASE_OUT },
  );
};

const playLeave = (header: HTMLElement, shot: MorphShot): void => {
  flipPersistent(header, shot, { delay: 60, duration: 380 });
  appear(byName(header, "site-name")[0], CLIP_OPEN, {
    delay: 200,
    duration: 220,
    easing: EASE_OUT,
  });
  appear(byName(header, "nav")[0], FADE_IN, { delay: 240, duration: 200, easing: EASE_OUT });
  appear(byName(header, "tools")[0], FADE_IN, { delay: 270, duration: 200, easing: EASE_OUT });
};

/** After the layout changed: start the move from the shot taken before it. */
export const playHeader = (
  shot: MorphShot,
  direction: MorphDirection,
  variant: MorphVariant,
): void => {
  const { header } = shot;
  if (isReduced()) {
    // No travel, scale, blur or clipping: the header's content cross-fades.
    header
      .querySelector<HTMLElement>("[data-top-bar-row]")
      ?.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 120, easing: "ease-out" });
    return;
  }
  // Where the layout puts the ∞: a copy of the BJ mark that goes back under it must reach exactly that.
  const logo = byName(header, "logo")[0]?.getBoundingClientRect();
  const context = { layer: ghostLayer(header), logo, variant };
  for (const ghost of shot.ghosts) {
    playGhost(ghost, context);
  }
  if (direction === "enter") {
    playEnter(header, shot, variant);
  } else {
    playLeave(header, shot);
  }
};
