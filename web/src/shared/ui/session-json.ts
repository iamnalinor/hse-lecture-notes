import type { z } from "zod";

/** A value kept in `sessionStorage`; `undefined` when there is none, or it no longer fits `schema`. */
export const readSession = <T>(key: string, schema: z.ZodType<T>): T | undefined => {
  try {
    const raw = sessionStorage.getItem(key);
    return raw === null ? undefined : schema.parse(JSON.parse(raw));
  } catch {
    return undefined;
  }
};

/** `undefined` removes the value. */
export const writeSession = (key: string, value: unknown): void => {
  try {
    if (value === undefined) {
      sessionStorage.removeItem(key);
    } else {
      sessionStorage.setItem(key, JSON.stringify(value));
    }
  } catch {
    // Private mode or quota exceeded: the state lives in memory until the page is loaded again.
  }
};
