const watched = new Set<HTMLElement>();
const shared: { observer?: ResizeObserver } = {};

/**
Offscreen chunks of a page skip their layout (`content-visibility`, prose.css). To measure a formula there, the
browser would lay out its whole chunk, so such formulas wait until the chunk gets near the screen.
*/
const isLayoutSkipped = (element: HTMLElement): boolean =>
  "checkVisibility" in element && !element.checkVisibility({ contentVisibilityAuto: true });

const updateTabStop = (element: HTMLElement): void => {
  if (isLayoutSkipped(element)) {
    return;
  }
  const width = element.getBoundingClientRect().width;
  const typeset = element.querySelector(".katex-html") ?? element.firstElementChild;
  // scrollWidth includes ink that protrudes past the formula's layout box, even for a single glyph.
  const typesetWidth = typeset?.getBoundingClientRect().width ?? 0;
  if (width === 0 || typesetWidth <= width + 0.5) {
    element.removeAttribute("tabindex");
    return;
  }
  element.setAttribute("tabindex", "0");
};

const start = (): ResizeObserver => {
  // WebKit can miss the size notification when the chunk of an inline formula gets its layout.
  document.addEventListener("contentvisibilityautostatechange", ({ target }) => {
    const formulas = target instanceof Element ? target.querySelectorAll(".math-inline") : [];
    for (const formula of formulas) {
      if (formula instanceof HTMLElement && watched.has(formula)) {
        updateTabStop(formula);
      }
    }
  });
  // KaTeX fonts can change the overflow width without resizing the scroll box.
  if ("fonts" in document) {
    document.fonts.addEventListener("loadingdone", () => {
      for (const element of watched) {
        updateTabStop(element);
      }
    });
  }
  return new ResizeObserver((entries) => {
    for (const { target } of entries) {
      if (target instanceof HTMLElement) {
        updateTabStop(target);
      }
    }
  });
};

/** Enables horizontal scrolling and keyboard focus when a formula is wider than its container. */
export const watchInlineMathScroll = (element: HTMLElement): (() => void) => {
  if (typeof ResizeObserver === "undefined") {
    updateTabStop(element);
    return () => {
      element.removeAttribute("tabindex");
    };
  }
  const observer = (shared.observer ??= start());
  watched.add(element);
  // WebKit can miss the initial notification for inline math.
  updateTabStop(element);
  observer.observe(element);
  return () => {
    watched.delete(element);
    observer.unobserve(element);
    element.removeAttribute("tabindex");
  };
};
