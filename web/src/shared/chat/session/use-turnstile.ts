import { useEffect } from "react";

import { getChatEnvConfig, isChatConfigured } from "#web/api/chat/client.ts";
import { loadTelegramSdk, warmupChatWidgets } from "#web/api/chat/widgets.ts";
import { captchaHooks, useIsCaptchaOpen } from "#web/shared/captcha/captcha-hooks.ts";

export const useTurnstile = (isOpen: boolean) => {
  const isTurnstileOpen = useIsCaptchaOpen();
  useEffect(() => {
    if (!(isOpen && isChatConfigured())) {
      return;
    }

    void loadTelegramSdk("preload");
    warmupChatWidgets(getChatEnvConfig().turnstileSiteKey, captchaHooks);
  }, [isOpen]);
  return {
    turnstileHooks: captchaHooks,
    turnstileOpen: isTurnstileOpen,
  };
};
