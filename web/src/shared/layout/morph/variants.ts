import { useSyncExternalStore } from "react";

/**
Candidate animations of the header between the notes and the contests section, to compare in a
preview (`?morph=<name>`, remembered for the tab). The owner picks one; the others are then deleted
together with their rules in `styles/header-morph.css`.
*/
export const MORPH_VARIANTS = ["slide", "fade", "dock"] as const;

export type MorphVariant = (typeof MORPH_VARIANTS)[number];

type Timing = { readonly enterMs: number; readonly leaveMs: number; readonly flipMs: number };

/** Keep in step with the durations in `styles/header-morph.css`. */
export const MORPH_TIMING: Record<MorphVariant, Timing> = {
  dock: { enterMs: 520, flipMs: 420, leaveMs: 160 },
  fade: { enterMs: 200, flipMs: 0, leaveMs: 120 },
  slide: { enterMs: 360, flipMs: 320, leaveMs: 140 },
};

const STORAGE_KEY = "hse_header_morph";
const DEFAULT_VARIANT: MorphVariant = "slide";

const isVariant = (value: unknown): value is MorphVariant =>
  MORPH_VARIANTS.some((variant) => variant === value);

const readVariant = (): MorphVariant => {
  try {
    const fromQuery = new URLSearchParams(location.search).get("morph");
    if (isVariant(fromQuery)) {
      sessionStorage.setItem(STORAGE_KEY, fromQuery);
      return fromQuery;
    }
    const stored = sessionStorage.getItem(STORAGE_KEY);
    return isVariant(stored) ? stored : DEFAULT_VARIANT;
  } catch {
    // Storage blocked: the default animation, which needs none.
    return DEFAULT_VARIANT;
  }
};

const unsubscribe = (): void => {
  // The variant is chosen once per page load.
};

const subscribe = (): (() => void) => unsubscribe;

export const useMorphVariant = (): MorphVariant =>
  useSyncExternalStore(subscribe, readVariant, () => DEFAULT_VARIANT);
