import { useEffect, useSyncExternalStore } from "react";
import { z } from "zod";

import { readStoredAuth } from "#web/api/chat/storage.ts";
import { readAfterSiteReload } from "#web/shared/offline/site-reload.ts";
import { writeSession } from "#web/shared/ui/session-json.ts";

/**
A request from outside the chat (the search): open a new thread with `text` as an unsent draft. `owner` is the
account that asked: another one, signed in from a different tab meanwhile, must not get the text.
*/
export type ChatLaunch = {
  readonly id: number;
  readonly owner: null | number;
  readonly text: string;
};

const PENDING_KEY = "hse_chat_launch";
/** The chat code of an outdated page may be gone: the request then waits for the reload that brings the new one. */
const saved = readAfterSiteReload(
  PENDING_KEY,
  z.object({ owner: z.number().nullable(), text: z.string() }),
);

const listeners = new Set<() => void>();
const state: { counter: number; pending: ChatLaunch | null } = {
  counter: 0,
  pending: saved === undefined ? null : { id: 0, ...saved },
};

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

/** Leaves a request for the session; it may not be mounted yet (the chat code downloads on the call). */
export const postChatLaunch = (text: string): void => {
  state.counter += 1;
  const owner = readStoredAuth().user?.id ?? null;
  state.pending = { id: state.counter, owner, text };
  writeSession(PENDING_KEY, { owner, text });
  for (const listener of listeners) {
    listener();
  }
};

/** The session of `owner` calls `apply` once for every request, however late it mounts. */
export const useChatLaunch = (owner: null | number, apply: (request: ChatLaunch) => void): void => {
  const request = useSyncExternalStore(
    subscribe,
    () => state.pending,
    () => null,
  );
  useEffect(() => {
    if (request?.owner !== owner || state.pending?.id !== request.id) {
      return;
    }
    state.pending = null;
    writeSession(PENDING_KEY, undefined);
    apply(request);
  }, [apply, owner, request]);
};
