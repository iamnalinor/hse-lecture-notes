import type { MorphVariant } from "./header-morph.ts";

/** The variant the owner has not chosen yet: the recommended one. Only the dev server and the local preview can switch it. */
export const DEFAULT_VARIANT: MorphVariant = "b";
const KEY = "hse_morph_variant";

const isVariant = (value: null | string): value is MorphVariant => value === "a" || value === "b";

export const readMorphVariant = (): MorphVariant => {
  if (!import.meta.env.DEV) {
    return DEFAULT_VARIANT;
  }
  const fromUrl = new URLSearchParams(globalThis.location.search).get("morph");
  if (isVariant(fromUrl)) {
    sessionStorage.setItem(KEY, fromUrl);
    return fromUrl;
  }
  const stored = sessionStorage.getItem(KEY);
  return isVariant(stored) ? stored : DEFAULT_VARIANT;
};

export const writeMorphVariant = (variant: MorphVariant): void => {
  sessionStorage.setItem(KEY, variant);
};
