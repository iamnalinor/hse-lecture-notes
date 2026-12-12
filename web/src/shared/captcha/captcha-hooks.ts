import { useSyncExternalStore } from "react";

import type { TurnstileHooks } from "#web/api/chat/widgets.ts";

import { createListeners } from "#web/shared/lib/listeners.ts";

export const TURNSTILE_HOST_ID = "hse-turnstile-host";

const state = { isInteractive: false };

const { emit, subscribe } = createListeners();

const setInteractive = (isNext: boolean): void => {
  if (state.isInteractive === isNext) {
    return;
  }
  state.isInteractive = isNext;
  emit();
};

/**
The one Turnstile widget of the page serves the chat and the contests: both ask for the allowance with these
hooks, so a challenge that needs the reader raises the same dialog (`CaptchaHost`) whoever asked.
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
