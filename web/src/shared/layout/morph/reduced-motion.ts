export const isReducedMotion = (): boolean =>
  typeof globalThis.matchMedia === "function" &&
  matchMedia("(prefers-reduced-motion: reduce)").matches;
