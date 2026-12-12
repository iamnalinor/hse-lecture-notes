import { type RefObject, useCallback, useRef } from "react";

import { isReducedMotion } from "./reduced-motion.ts";
import { MORPH_TIMING, type MorphVariant } from "./variants.ts";

const EASING = "cubic-bezier(0.22, 1, 0.36, 1)";

const rectsOf = (root: HTMLElement): Map<string, DOMRect> =>
  new Map(
    [...root.querySelectorAll<HTMLElement>("[data-flip]")].map((element) => [
      element.dataset["flip"] ?? "",
      element.getBoundingClientRect(),
    ]),
  );

/**
Controls that stay across the swap (the theme button) glide from where they were to where they are now
(FLIP), instead of jumping when their neighbours go away. `remember` runs right before the swap renders,
`play` right after it is committed.
*/
export const useFlip = (
  root: RefObject<HTMLElement | null>,
  variant: MorphVariant,
): { readonly play: () => void; readonly remember: () => void } => {
  const beforeRef = useRef(new Map<string, DOMRect>());
  const remember = useCallback(() => {
    beforeRef.current = root.current === null ? new Map<string, DOMRect>() : rectsOf(root.current);
  }, [root]);

  const play = useCallback(() => {
    const element = root.current;
    const { flipMs } = MORPH_TIMING[variant];
    const previous = beforeRef.current;
    beforeRef.current = new Map<string, DOMRect>();
    if (element === null || flipMs === 0 || previous.size === 0 || isReducedMotion()) {
      return;
    }
    for (const target of element.querySelectorAll<HTMLElement>("[data-flip]")) {
      const from = previous.get(target.dataset["flip"] ?? "");
      if (from === undefined || typeof target.animate !== "function") {
        continue;
      }
      const delta = from.left - target.getBoundingClientRect().left;
      if (Math.abs(delta) > 0.5) {
        target.animate(
          [{ transform: `translateX(${String(delta)}px)` }, { transform: "translateX(0)" }],
          { duration: flipMs, easing: EASING },
        );
      }
    }
  }, [root, variant]);

  return { play, remember };
};
