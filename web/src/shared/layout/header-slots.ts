import { useSyncExternalStore } from "react";

import { createListeners } from "#web/shared/lib/listeners.ts";

/**
Places in the header that the contests section fills: it renders into them from its own layout (a portal),
so its controls stay under the one provider of the section while the header, a sibling of the page, owns the places.
*/
export type HeaderSlotName = "account" | "banner" | "crumb" | "deadline" | "row2" | "tabs";

const elements = new Map<HeaderSlotName, HTMLElement>();
const flags = { isContestOpen: false };
const { emit, subscribe } = createListeners();

const refs: Partial<Record<HeaderSlotName, (element: HTMLElement | null) => void>> = {};

/** A stable ref callback for the place `name`: the header passes it to the element that is the place. */
export const headerSlotRef = (name: HeaderSlotName): ((element: HTMLElement | null) => void) => {
  const existing = refs[name];
  if (existing !== undefined) {
    return existing;
  }
  const ref = (element: HTMLElement | null): void => {
    if (element === null) {
      elements.delete(name);
    } else {
      elements.set(name, element);
    }
    emit();
  };
  refs[name] = ref;
  return ref;
};

export const useHeaderSlot = (name: HeaderSlotName): HTMLElement | null =>
  useSyncExternalStore(
    subscribe,
    () => elements.get(name) ?? null,
    () => null,
  );

/** Whether a contest is open: the header then has the tabs (on a phone, a second row) and a shorter brand. */
export const setHeaderContestOpen = (isOpen: boolean): void => {
  if (flags.isContestOpen === isOpen) {
    return;
  }

  flags.isContestOpen = isOpen;
  emit();
};

export const useIsHeaderContestOpen = (): boolean =>
  useSyncExternalStore(
    subscribe,
    () => flags.isContestOpen,
    () => false,
  );
