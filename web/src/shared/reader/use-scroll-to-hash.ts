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
    target.scrollIntoView({ block: "start" });
    return flashTarget(visibleTarget(target), "flash", 1400);
  }, [hash, key, pathname]);
};
