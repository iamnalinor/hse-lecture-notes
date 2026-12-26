const watched = new Set<HTMLElement>();
const shared: { observer?: ResizeObserver; waiting?: IntersectionObserver } = {};

const measure = (element: HTMLElement): void => {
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

/**
Offscreen chunks of a page skip their layout (`content-visibility`, prose.css). To measure a formula there, the
browser would lay out its whole chunk, so such formulas wait here until they come to the screen.
*/
const waitForScreen = (element: HTMLElement): void => {
  shared.waiting ??= new IntersectionObserver((entries, observer) => {
    for (const { isIntersecting, target } of entries) {
      if (!(isIntersecting && target instanceof HTMLElement)) {
        continue;
      }

      observer.unobserve(target);
      measure(target);
    }
  });
  shared.waiting.observe(element);
};

const isLayoutSkipped = (element: HTMLElement): boolean =>
  "checkVisibility" in element && !element.checkVisibility({ contentVisibilityAuto: true });

const updateTabStop = (element: HTMLElement): void => {
  if (isLayoutSkipped(element)) {
    waitForScreen(element);
  } else {
    measure(element);
  }
};

const start = (): ResizeObserver => {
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
    shared.waiting?.unobserve(element);
    element.removeAttribute("tabindex");
  };
};
