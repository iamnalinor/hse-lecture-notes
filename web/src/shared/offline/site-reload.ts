import { z } from "zod";

import { readSession, writeSession } from "#web/shared/ui/session-json.ts";

const KEY = "hse_site_reload";
/** Keys of what was on screen. The next visit must not see them, whatever code it loads or does not load. */
const SCREEN_PREFIX = "hse_screen:";

/**
Loads the page to move it to a new version of the site. The reader followed a link or pressed the site's own
button and did not ask to start over, so the next page picks up what was on screen (`isAfterSiteReload`).
*/
export const reloadSite = (load: () => void): void => {
  writeSession(KEY, true);
  load();
};

const wasMarked = (): boolean => {
  const isMarked = readSession(KEY, z.boolean()) === true;
  writeSession(KEY, undefined);
  return isMarked;
};

/** False on a visit and on the browser's own reload. Read once: the mark must not outlive this page load. */
export const isAfterSiteReload = wasMarked();

/** Drops what was kept under the names that start like this, all of it by default. */
export const forgetScreen = (names = ""): void => {
  try {
    for (const key of Object.keys(sessionStorage)) {
      if (key.startsWith(SCREEN_PREFIX + names)) {
        sessionStorage.removeItem(key);
      }
    }
  } catch {
    // Without the storage there is nothing to forget.
  }
};
if (!isAfterSiteReload) {
  forgetScreen();
}

/** What was on screen before `reloadSite`; nothing on a visit. */
export const readScreen = <T>(name: string, schema: z.ZodType<T>): T | undefined =>
  readSession(SCREEN_PREFIX + name, schema);

export const writeScreen = (name: string, value: unknown): void => {
  writeSession(SCREEN_PREFIX + name, value);
};
