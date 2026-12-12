import { useSyncExternalStore } from "react";

import type { TurnstileHooks } from "#web/api/chat/widgets.ts";

export const TURNSTILE_HOST_ID = "hse-turnstile-host";

const state = { isInteractive: false };
const listeners = new Set<() => void>();

const setInteractive = (isNext: boolean): void => {
  if (state.isInteractive === isNext) {
    return;
  }
  state.isInteractive = isNext;
  for (const listener of listeners) {
    listener();
  }
};

const subscribe = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

/**
The one Turnstile widget serves the chat and the contests: both pass these hooks, so a challenge that needs
the reader raises the same dialog (`CaptchaHost`) whoever asked for the allowance.
*/
export const captchaHooks: TurnstileHooks = {
  getContainer: () => document.querySelector<HTMLElement>(`#${TURNSTILE_HOST_ID}`),
  onInteractiveClose: () => {
    setInteractive(false);
  },
  onInteractiveOpen: () => {
    setInteractive(true);
  },
};

export const useIsCaptchaOpen = (): boolean =>
  useSyncExternalStore(
    subscribe,
    () => state.isInteractive,
    () => false,
  );
