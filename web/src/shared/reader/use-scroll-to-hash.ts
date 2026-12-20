import { useEffect } from "react";
import { useLocation } from "react-router";

import { findMaterialTarget, openTargetDetails } from "#web/shared/ui/dom.ts";
import { flashTarget } from "#web/shared/ui/flash-target.ts";

const visibleTarget = (target: Element): Element => {
  // A section is too big to light up: flash its heading (or summary of a folded ticket) instead.
  if (target.tagName !== "SECTION") {
    return target;
  }
  const first = target.firstElementChild;
  return first?.matches("details[data-ticket]") === true
    ? (first.querySelector(":scope > summary") ?? first)
    : (first ?? target);
};

/** Offscreen blocks replace their estimated heights in batches as the viewport moves. */
const alignAfterLayout = (target: Element): (() => void) => {
  target.scrollIntoView({ block: "start" });
  const top = target.getBoundingClientRect().top;
  const controller = new AbortController();
  const cancel = (): void => {
    controller.abort();
  };
  for (const type of ["wheel", "pointerdown", "touchstart", "keydown"]) {
    globalThis.addEventListener(type, cancel, { passive: true, signal: controller.signal });
  }
  const align = (remaining: number): void => {
    if (controller.signal.aborted) {
      return;
    }
    if (Math.abs(target.getBoundingClientRect().top - top) > 1) {
      target.scrollIntoView({ block: "start" });
    }
    if (remaining === 0) {
      cancel();
      return;
    }
    globalThis.requestAnimationFrame(() => {
      align(remaining - 1);
    });
  };
  align(6);
  return cancel;
};

/** After navigation to `#anchor`: open folded proofs and tickets around it, scroll to it, highlight it. */
export const useScrollToHash = (): void => {
  const { hash, key, pathname } = useLocation();
  useEffect(() => {
    const entryScroll = document.querySelector<HTMLElement>("#root")?.dataset["entryScroll"];
    if (Object.is(entryScroll, hash)) {
      return;
    }
    const target =
      hash === ""
        ? null
        : findMaterialTarget(hash, pathname.split("/").findLast((part) => part !== "") ?? "");
    if (target === null) {
      return;
    }
    openTargetDetails(target);
    const stop = alignAfterLayout(target);
    const clearFlash = flashTarget(visibleTarget(target), "flash", 1400);
    return () => {
      stop();
      clearFlash();
    };
  }, [hash, key, pathname]);
};
