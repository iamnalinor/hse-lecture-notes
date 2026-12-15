import { useLayoutEffect } from "react";

export const useSectionIcon = (isContests: boolean): void => {
  useLayoutEffect(() => {
    if (!isContests) {
      return;
    }
    // A browser can prefer a size-specific PNG or ICO over the SVG.
    const originals = [...document.head.querySelectorAll('link[rel="icon"]')];
    const icon = document.createElement("link");
    icon.rel = "icon";
    icon.type = "image/svg+xml";
    icon.href = `${import.meta.env.BASE_URL}bj-favicon.svg`;
    for (const original of originals) {
      original.remove();
    }
    document.head.append(icon);
    return () => {
      icon.replaceWith(...originals);
    };
  }, [isContests]);
};
