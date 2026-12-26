/** Input by which the reader takes over the scrolling. */
const READER_INPUT = ["wheel", "pointerdown", "touchstart", "keydown"];
/** The place has settled after this many frames without a shift. */
const QUIET_FRAMES = 6;
/** A target near the end of the page may never reach its place: do not try forever. */
const MAX_FRAMES = 60;

/**
Keeps the page aligned until the reader takes over: frame by frame until nothing moves, then again at every
change of its height. Offscreen blocks replace their estimated heights as the viewport moves, and the question
rows of a prep page change height once typeset. `didMove` aligns the page and says whether it had to scroll. Returns the
function that stops it.
*/
export const keepInPlace = (didMove: () => boolean): (() => void) => {
  const controller = new AbortController();
  const { signal } = controller;
  const stop = (): void => {
    controller.abort();
  };
  for (const type of READER_INPUT) {
    globalThis.addEventListener(type, stop, { passive: true, signal });
  }
  let frame = 0;
  const settle = (quiet: number, remaining: number): void => {
    const next = didMove() ? QUIET_FRAMES : quiet - 1;
    if (next > 0 && remaining > 0) {
      frame = globalThis.requestAnimationFrame(() => {
        settle(next, remaining - 1);
      });
    }
  };
  const start = (): void => {
    globalThis.cancelAnimationFrame(frame);
    settle(QUIET_FRAMES, MAX_FRAMES);
  };
  start();
  const observer = typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(start);
  observer?.observe(document.body);
  signal.addEventListener("abort", () => {
    globalThis.cancelAnimationFrame(frame);
    observer?.disconnect();
  });
  return stop;
};
