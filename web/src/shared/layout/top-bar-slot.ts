import type { ComponentType } from "react";

import { useMatches } from "react-router";

/** A route puts its header controls in the top bar through `handle`: `shared/` never imports a feature. */
export type TopBarSlotHandle = { readonly topBarSlot?: ComponentType };

const isSlotHandle = (handle: unknown): handle is { readonly topBarSlot: ComponentType } =>
  typeof handle === "object" &&
  handle !== null &&
  "topBarSlot" in handle &&
  typeof handle.topBarSlot === "function";

/** The slot of the deepest matched route that has one. */
export const useTopBarSlot = (): ComponentType | undefined =>
  useMatches()
    .map((match) => match.handle)
    .findLast(isSlotHandle)?.topBarSlot;
