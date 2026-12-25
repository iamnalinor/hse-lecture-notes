import { z } from "zod";

import { readSession, writeSession } from "./session-json.ts";

/**
Which `<details>` of a list are open, kept in the session under `storageKey`. `undefined`: nothing was saved yet,
as opposed to an empty set, when the reader closed them all.
*/
export const loadOpen = (storageKey: string): ReadonlySet<string> | undefined => {
  const keys = readSession(storageKey, z.array(z.string()));
  return keys === undefined ? undefined : new Set(keys);
};

export const saveOpen = (storageKey: string, keys: readonly string[]): void => {
  writeSession(storageKey, keys);
};
