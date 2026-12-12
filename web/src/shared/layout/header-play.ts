import { dropWhenDone, EASE_IN, EASE_OUT, isReduced, type MorphDirection } from "./header-morph.ts";
import { byName, type Ghost, ghostLayer, makeGhost, type MorphShot } from "./header-shot.ts";

type Timing = { readonly delay: number; readonly duration: number };

/** An element from where it was (`first`) to where the layout now puts it: the ∞ and the theme button. */
const flip = (element: HTMLElement, first: DOMRect, timing: Timing): void => {
  const last = element.getBoundingClientRect();
  if (last.width === 0) {
    return;
  }
  const move = `translate(${String(first.left - last.left)}px, ${String(first.top - last.top)}px)`;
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

const offset = (x: number, y: number, scale: number) =>
  `translate(${String(x)}px, ${String(y)}px) scale(${String(scale)})`;
// The whole brand travels as one unit. Clip it to the button icon at the narrow end.
const travel = (
  brand: Ghost,
  launch: DOMRect,
  { layer, isEntering }: { layer: HTMLElement; isEntering: boolean },
): void => {
  const size = 28;
  const dx = launch.x + (launch.width - size) / 2 - brand.rect.x;
  const dy = launch.y + (launch.height - brand.rect.height) / 2 - brand.rect.y;
  Object.assign(brand.clone.style, { transformOrigin: `${String(size / 2)}px center` });
  const frames = [
    {
      clipPath: `inset(0 calc(100% - ${String(size)}px) 0 0)`,
      transform: offset(dx, dy, launch.width / size),
    },
    { clipPath: "inset(0 0 0 0)", transform: offset(dx * 0.48, dy - 7, 0.93) },
    { clipPath: "inset(0 0 0 0)", transform: offset(0, 0, 1) },
  ];
  leaveAs(brand, layer, {
    delay: 0,
    duration: isEntering ? 480 : 420,
    easing: "cubic-bezier(0.35, 0, 0.15, 1)",
    frames: isEntering ? frames : frames.toReversed(),
  });
};

const hideDuringTravel = (element: HTMLElement, duration: number): void => {
  dropWhenDone(element.animate([{ opacity: 0 }, { opacity: 0 }], { duration }));
};

const playGhost = (ghost: Ghost, layer: HTMLElement, header: HTMLElement): void => {
  if (ghost.name === "brand") {
    const launch = byName(header, "launch")[0];
    if (launch !== undefined) {
      travel(ghost, launch.getBoundingClientRect(), { layer, isEntering: false });
      hideDuringTravel(launch, 420);
      return;
    }
  }
  leaveAs(ghost, layer, {
    delay: 0,
    duration: 130,
    easing: EASE_IN,
    frames: [{ opacity: ghost.opacity }, { opacity: 0 }],
  });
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

const playEnter = (header: HTMLElement, shot: MorphShot): void => {
  flipPersistent(header, shot, { delay: 0, duration: 420 });
  appear(byName(header, "slash")[0], [{ opacity: 0 }, { opacity: 1 }], {
    delay: 290,
    duration: 130,
    easing: EASE_OUT,
  });
  const launch = shot.rects.get("launch");
  const link = byName(header, "brand")[0];
  if (launch === undefined || link === undefined) {
    return;
  }
  const brand = makeGhost(link, "brand", header.getBoundingClientRect());
  if (brand === undefined) {
    return;
  }

  travel(brand, launch, { layer: ghostLayer(header), isEntering: true });
  hideDuringTravel(link, 480);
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
export const playHeader = (shot: MorphShot, direction: MorphDirection): void => {
  const { header } = shot;
  if (isReduced()) {
    // No travel, scale, blur or clipping: the header's content cross-fades.
    header
      .querySelector<HTMLElement>("[data-top-bar-row]")
      ?.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 120, easing: "ease-out" });
    return;
  }
  const layer = ghostLayer(header);
  for (const ghost of shot.ghosts) {
    playGhost(ghost, layer, header);
  }
  if (direction === "enter") {
    playEnter(header, shot);
  } else {
    playLeave(header, shot);
  }
};
