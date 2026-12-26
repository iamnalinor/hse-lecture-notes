import { useEffect } from "react";
import { type Location, NavigationType, useLocation, useNavigationType } from "react-router";

import { findMaterialTarget, openTargetDetails } from "#web/shared/ui/dom.ts";
import { flashTarget } from "#web/shared/ui/flash-target.ts";

import { keepInPlace } from "./keep-in-place.ts";

/** A section is too big to light up: flash its heading instead. */
const visibleTarget = (target: Element): Element =>
  target.tagName === "SECTION" ? (target.firstElementChild ?? target) : target;

const alignTo = (target: Element): (() => void) => {
  target.scrollIntoView({ block: "start" });
  const top = target.getBoundingClientRect().top;
  return keepInPlace(() => {
    const isShifted = Math.abs(target.getBoundingClientRect().top - top) > 1;
    if (isShifted) {
      target.scrollIntoView({ block: "start" });
    }
    return isShifted;
  });
};

/** History entries already shown, by key; the object tells a return to an entry from a repeated effect. */
const shown = new Map<string, Location>();

/**
After navigation to `#anchor`: open the folded blocks around it, scroll to it, highlight it. «Назад» to an
entry already shown leaves the page where the reader left it (`ScrollRestoration`), not at the anchor.
*/
export const useScrollToHash = (): void => {
  const location = useLocation();
  const isTraversal = useNavigationType() === NavigationType.Pop;
  useEffect(() => {
    const { hash, key, pathname } = location;
    const previous = shown.get(key);
    shown.set(key, previous ?? location);
    if (isTraversal && previous !== undefined && previous !== location) {
      return;
    }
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
    const stop = alignTo(target);
    const clearFlash = flashTarget(visibleTarget(target), "flash", 1400);
    return () => {
      stop();
      clearFlash();
    };
  }, [isTraversal, location]);
};
