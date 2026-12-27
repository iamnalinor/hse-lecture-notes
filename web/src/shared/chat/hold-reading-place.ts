import { keepInPlace } from "#web/shared/reader/keep-in-place.ts";

const DESKTOP_QUERY = "(min-width: 721px)";
const BLOCKS = "p, li, h1, h2, h3, h4, h5, h6, figure, table, .math-display";
/** Below the sticky header. */
const TOP_PX = 80;
const STEP_PX = 24;

/** The topmost block under the middle of the reading column. */
const blockInView = (): Element | null => {
  const content = document.querySelector("#content");
  if (content === null) {
    return null;
  }
  const { left, width } = content.getBoundingClientRect();
  for (let y = TOP_PX; y < globalThis.innerHeight; y += STEP_PX) {
    const block = document.elementFromPoint(left + width / 2, y)?.closest(BLOCKS) ?? null;
    if (block !== null && content.contains(block)) {
      return block;
    }
  }
  return null;
};

const held = { stop: (): void => undefined };

/**
The panel takes its width from the notes beside it, and the lines above break anew: without this the paragraph being
read slides out of view. Called before the layout changes. On a phone the panel covers the page, which stays put.
*/
export const holdReadingPlace = (): void => {
  held.stop();
  if (
    globalThis.scrollY === 0 ||
    typeof globalThis.matchMedia !== "function" ||
    !matchMedia(DESKTOP_QUERY).matches
  ) {
    return;
  }
  const block = blockInView();
  if (block === null) {
    return;
  }
  const { top } = block.getBoundingClientRect();
  // From the next frame: the key press that toggles the panel is still on its way up to the window, where it
  // would count as the reader taking over.
  const frame = globalThis.requestAnimationFrame(() => {
    held.stop = keepInPlace(() => {
      const shift = block.isConnected ? block.getBoundingClientRect().top - top : 0;
      if (Math.abs(shift) < 1) {
        return false;
      }
      globalThis.scrollBy({ behavior: "instant", top: shift });
      return true;
    });
  });
  held.stop = () => {
    globalThis.cancelAnimationFrame(frame);
  };
};
