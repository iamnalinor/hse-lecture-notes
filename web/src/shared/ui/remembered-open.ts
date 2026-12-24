import { z } from "zod";

/**
Which `<details>` of a list are open, kept in the session under `storageKey`. `undefined`: nothing was saved yet,
as opposed to an empty set, when the reader closed them all.
*/
export const loadOpen = (storageKey: string): ReadonlySet<string> | undefined => {
  try {
    const raw = sessionStorage.getItem(storageKey);
    return raw === null ? undefined : new Set(z.array(z.string()).parse(JSON.parse(raw)));
  } catch {
    return undefined;
  }
};

export const saveOpen = (storageKey: string, keys: readonly string[]): void => {
  try {
    sessionStorage.setItem(storageKey, JSON.stringify(keys));
  } catch {
    // private mode or quota exceeded: open state stays in memory until navigation
  }
};
