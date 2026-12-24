import { z } from "zod";

import { readSession, writeSession } from "#web/shared/ui/session-json.ts";

const KEY = "hse_site_reload";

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

/**
What was on screen, for a page that follows `reloadSite`. A visit drops it: left in place, it would come back
with some later site reload.
*/
export const readAfterSiteReload = <T>(key: string, schema: z.ZodType<T>): T | undefined => {
  if (isAfterSiteReload) {
    return readSession(key, schema);
  }
  writeSession(key, undefined);
  return undefined;
};
