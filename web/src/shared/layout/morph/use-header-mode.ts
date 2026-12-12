import { useEffect, useState } from "react";

import { isReducedMotion } from "./reduced-motion.ts";
import { MORPH_TIMING, type MorphVariant } from "./variants.ts";

export type HeaderMode = "contests" | "site";

/** `leaving`: the old controls fade out; `entering`: the new ones come in; then `idle`. */
export type HeaderPhase = "entering" | "idle" | "leaving";

type State = { readonly mode: HeaderMode; readonly phase: HeaderPhase };

/**
Walks the header from one mode to the other in two steps, so that the controls of the mode being left stay
on screen while they fade, and the new ones mount (and animate in) only afterwards. `onSwap` runs right before
the swap renders.
*/
export const useHeaderMode = (
  target: HeaderMode,
  variant: MorphVariant,
  onSwap: () => void,
): State => {
  const [state, setState] = useState<State>({ mode: target, phase: "idle" });
  const { mode, phase } = state;
  const { enterMs, leaveMs } = MORPH_TIMING[variant];

  if (phase === "leaving" && mode === target) {
    setState({ mode, phase: "idle" });
  } else if (mode !== target && phase !== "leaving") {
    setState(isReducedMotion() ? { mode: target, phase: "idle" } : { mode, phase: "leaving" });
  }

  useEffect(() => {
    if (phase === "idle") {
      return;
    }
    const timer = setTimeout(
      () => {
        if (phase === "leaving") {
          onSwap();
          setState({ mode: target, phase: "entering" });
        } else {
          setState({ mode, phase: "idle" });
        }
      },
      phase === "leaving" ? leaveMs : enterMs,
    );
    return () => {
      clearTimeout(timer);
    };
  }, [phase, mode, target, leaveMs, enterMs, onSwap]);

  return state;
};
