const watched = new Set<HTMLElement>();
const shared: { observer?: ResizeObserver } = {};

const updateTabStop = (element: HTMLElement): void => {
  if (element.clientWidth === 0 || element.scrollWidth <= element.clientWidth) {
    element.removeAttribute("tabindex");
    return;
  }
  element.setAttribute("tabindex", "0");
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

/** Makes an inline formula reachable by Tab only while it can scroll horizontally. */
export const watchInlineMathScroll = (element: HTMLElement): (() => void) => {
  if (typeof ResizeObserver === "undefined") {
    updateTabStop(element);
    return () => {
      element.removeAttribute("tabindex");
    };
  }
  const observer = (shared.observer ??= start());
  watched.add(element);
  observer.observe(element);
  return () => {
    watched.delete(element);
    observer.unobserve(element);
    element.removeAttribute("tabindex");
  };
};
