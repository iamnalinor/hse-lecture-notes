const highlight: { clear: (() => void) | undefined } = { clear: undefined };

/** Repeated jumps move the highlight and restart its lifetime, including with reduced motion. */
export const flashTarget = (
  element: Element,
  className: string,
  duration: number,
): (() => void) => {
  highlight.clear?.();
  element.getBoundingClientRect();
  element.classList.add(className);
  const timer = globalThis.setTimeout(() => {
    clear();
  }, duration);
  const clear = (event?: Event): void => {
    if ((event !== undefined && event.target !== element) || highlight.clear !== clear) {
      return;
    }
    highlight.clear = undefined;
    globalThis.clearTimeout(timer);
    element.removeEventListener("animationend", clear);
    element.classList.remove(className);
  };
  element.addEventListener("animationend", clear);
  highlight.clear = clear;
  return clear;
};
