import { z } from "zod";

import { readScreen, writeScreen } from "#web/shared/offline/site-reload.ts";

/**
The thread each account has shown in this page load. The chat mounts twice when the entry page is slow (the
loading shell, then the page), and what the reader opened meanwhile stays on screen. A visit starts without
one: the chat opens on a new chat, not on the account's last thread. Loading a new version of the site is not
a visit: the threads come back from the session.
*/
const SHOWN_KEY = "chat_shown";
const ShownEntry = z.tuple([z.string(), z.string().nullable()]);
const shownThreads = new Map(readScreen(SHOWN_KEY, z.array(ShownEntry)));

/** `null` is a new chat, `undefined` means nothing was shown yet. */
export const shownThread = (pageKey: string): null | string | undefined =>
  shownThreads.get(pageKey);

export const setShownThread = (pageKey: string, threadId: null | string): void => {
  shownThreads.set(pageKey, threadId);
  writeScreen(SHOWN_KEY, [...shownThreads]);
};

/** For the shell, which does not know the account yet: whether a thread is about to come back. */
export const hasShownThread = (): boolean => [...shownThreads.values()].some((id) => id !== null);

/** For tests: each starts on a new chat. */
export const forgetShownThreads = (): void => {
  shownThreads.clear();
};
