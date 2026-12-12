import type { MorphDirection } from "./header-morph.ts";

/** The header's own pieces that go when the section is entered, and the section's that go when it is left. */
const LEAVING: Record<MorphDirection, readonly string[]> = {
  enter: ["site-name", "nav", "tools"],
  leave: ["slash", "brand", "crumb", "tabs", "deadline", "account"],
};

const PERSISTENT = ["logo", "theme", "launch"] as const;

export type Ghost = {
  readonly clone: HTMLElement;
  readonly name: string;
  readonly opacity: number;
  readonly rect: DOMRect;
};

export type MorphShot = {
  readonly ghosts: readonly Ghost[];
  readonly header: HTMLElement;
  /** Where the persistent pieces are drawn right now, a running move included. */
  readonly rects: ReadonlyMap<string, DOMRect>;
};

export const byName = (root: ParentNode, name: string): HTMLElement[] => [
  ...root.querySelectorAll<HTMLElement>(`[data-morph="${CSS.escape(name)}"]`),
];

export const ghostLayer = (header: HTMLElement): HTMLElement => {
  const existing = header.querySelector<HTMLElement>("[data-morph-ghosts]");
  if (existing !== null) {
    return existing;
  }
  const layer = document.createElement("div");
  layer.dataset["morphGhosts"] = "";
  layer.setAttribute("aria-hidden", "true");
  layer.inert = true;
  Object.assign(layer.style, {
    inset: "0",
    overflow: "clip",
    pointerEvents: "none",
    position: "absolute",
    zIndex: "1",
  });
  header.append(layer);
  return layer;
};

const stripIdentity = (clone: HTMLElement): void => {
  const elements = [clone, ...clone.querySelectorAll<HTMLElement>("*")];
  for (const element of elements) {
    element.removeAttribute("id");
    delete element.dataset["morph"];
    element.removeAttribute("name");
    element.removeAttribute("aria-controls");
  }
};

export const makeGhost = (
  source: HTMLElement,
  name: string,
  origin: DOMRect,
): Ghost | undefined => {
  const rect = source.getBoundingClientRect();
  if (rect.width <= 1 || rect.height <= 1) {
    return undefined;
  }
  const clone = source.cloneNode(true) as HTMLElement;
  const launch = byName(clone, "launch")[0];
  if (launch !== undefined) {
    launch.style.visibility = "hidden";
  }
  stripIdentity(clone);
  clone.inert = true;
  clone.dataset["morphGhost"] = name;
  const style = getComputedStyle(source);
  Object.assign(clone.style, {
    color: style.color,
    font: style.font,
    letterSpacing: style.letterSpacing,
    lineHeight: style.lineHeight,
    height: `${String(rect.height)}px`,
    left: `${String(rect.left - origin.left)}px`,
    margin: "0",
    position: "absolute",
    top: `${String(rect.top - origin.top)}px`,
    width: `${String(rect.width)}px`,
  });
  return { clone, name, opacity: Number(style.opacity), rect };
};

/** Drops what an earlier round left: a running move and the copies of what went. */
export const clearHeaderMotion = (header: HTMLElement): void => {
  const running = header.getAnimations({ subtree: true });
  for (const animation of running) {
    animation.cancel();
  }
  header.querySelector("[data-morph-ghosts]")?.replaceChildren();
};

/** Before the layout changes: where the persistent pieces are, and a copy of everything that is about to go. */
export const captureHeader = (header: HTMLElement, direction: MorphDirection): MorphShot => {
  const origin = header.getBoundingClientRect();
  const rects = new Map<string, DOMRect>();
  for (const name of PERSISTENT) {
    const element = byName(header, name)[0];
    if (element !== undefined) {
      rects.set(name, element.getBoundingClientRect());
    }
  }
  const ghosts = LEAVING[direction].flatMap((name) =>
    byName(header, name).flatMap((source) => makeGhost(source, name, origin) ?? []),
  );
  // Measured and copied first: now an unfinished move of the previous round is dropped.
  clearHeaderMotion(header);
  return { ghosts, header, rects };
};
