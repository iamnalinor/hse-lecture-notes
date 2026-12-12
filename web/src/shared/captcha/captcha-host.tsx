import { isChatConfigured } from "#web/api/chat/http.ts";

import { useIsCaptchaOpen } from "./captcha-hooks.ts";
import { TurnstileModal } from "./turnstile-modal.tsx";

/** The widget's code (and the fingerprinting beside it) is not part of the shell: it is already loaded when a challenge is open. */
const cancelAfterLoad = async (): Promise<void> => {
  const { cancelActiveTurnstile } = await import("#web/api/chat/widgets.ts");
  cancelActiveTurnstile();
};

const cancelChallenge = (): void => {
  void cancelAfterLoad();
};

/** Mounted once by the app shell: the dialog and the host element of the shared Turnstile widget. */
export const CaptchaHost = () => {
  const isOpen = useIsCaptchaOpen();
  return isChatConfigured() ? (
    <TurnstileModal cancelTurnstile={cancelChallenge} turnstileOpen={isOpen} />
  ) : null;
};
