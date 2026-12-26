import { type RefObject, useLayoutEffect, useRef, useState } from "react";
import { useLocation } from "react-router";

import { isContestsPath } from "#web/domain/paths.ts";
import { useSectionIcon } from "#web/shared/ui/section-icon.ts";

import { markMorphStart, markSectionSince } from "./header-morph.ts";
import { playHeader } from "./header-play.ts";
import { captureHeader } from "./header-shot.ts";
import { usePendingPathname } from "./use-pending-pathname.ts";

export type HeaderMode = "contests" | "notes";

/**
Where the header is going: a click on a link to or from the contests section changes it at once (the
navigation's target), not when the section's code and data have arrived.
*/
const useTargetMode = (): HeaderMode => {
  const { pathname } = useLocation();
  const pending = usePendingPathname();
  return isContestsPath(pending ?? pathname) ? "contests" : "notes";
};

/** True while `isOn` is true and for `ms` after it turns false. */
export const useIsHeld = (isOn: boolean, ms: number): boolean => {
  const [isHeld, setIsHeld] = useState(isOn);
  const [wasOn, setWasOn] = useState(isOn);
  if (wasOn !== isOn) {
    setWasOn(isOn);
    if (isOn) {
      setIsHeld(true);
    }
  }
  useLayoutEffect(() => {
    if (isOn) {
      return;
    }
    const timer = setTimeout(() => {
      setIsHeld(false);
    }, ms);
    return () => {
      clearTimeout(timer);
    };
  }, [isOn, ms]);
  return isOn || isHeld;
};

/**
The header draws the form of the target, but the move needs the old one on screen first: a render with the old
form lets the move take its measurements and copies, and the next render (before the first paint) is the new
form with the move on top of it. A visit that starts in the section is no move.
*/
export const useHeaderMode = (): { headerRef: RefObject<HTMLElement | null>; mode: HeaderMode } => {
  const target = useTargetMode();
  useSectionIcon(target === "contests");
  const headerRef = useRef<HTMLElement>(null);
  const pendingRef = useRef<(() => void) | undefined>(undefined);
  const [mode, setMode] = useState<HeaderMode>(target);
  const [startedIn] = useState(target);
  useLayoutEffect(() => {
    if (startedIn === "contests") {
      markSectionSince(performance.now());
    }
  }, [startedIn]);
  useLayoutEffect(() => {
    if (target === mode) {
      return;
    }
    const header = headerRef.current;
    if (header !== null) {
      const direction = target === "contests" ? "enter" : "leave";
      const isHadFocus = header.contains(document.activeElement);
      const shot = captureHeader(header, direction);

      pendingRef.current = () => {
        playHeader(shot, direction);
        if (isHadFocus && document.activeElement === document.body) {
          document.querySelector<HTMLElement>("#content")?.focus({ preventScroll: true });
        }
      };
      markMorphStart(performance.now());
    }
    // eslint-disable-next-line react-hooks/set-state-in-effect, @eslint-react/set-state-in-effect -- the move needs one render in the old form first
    setMode(target);
  }, [mode, target]);
  useLayoutEffect(() => {
    const play = pendingRef.current;
    pendingRef.current = undefined;
    play?.();
  }, [mode]);
  return { headerRef, mode };
};
