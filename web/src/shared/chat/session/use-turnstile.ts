import { useEffect, useState } from "react";

import { getChatEnvConfig, isChatConfigured } from "#web/api/chat/client.ts";
import { loadTelegramSdk, warmupChatWidgets } from "#web/api/chat/widgets.ts";
import { captchaHooks, useIsCaptchaOpen } from "#web/shared/captcha/captcha-hooks.ts";

const sdkStatus = async () => {
  try {
    await loadTelegramSdk();
    return "ready" as const;
  } catch {
    return "failed" as const;
  }
};

export const useTurnstile = (isOpen: boolean) => {
  const isTurnstileOpen = useIsCaptchaOpen();
  const [telegramSdk, setTelegramSdk] = useState<"failed" | "loading" | "ready">("loading");
  const retryTelegram = async () => {
    setTelegramSdk("loading");
    setTelegramSdk(await sdkStatus());
  };
  useEffect(() => {
    if (!(isOpen && isChatConfigured())) {
      return;
    }

    let isActive = true;
    const prepare = async () => {
      const status = await sdkStatus();
      if (isActive) {
        setTelegramSdk(status);
      }
    };
    void prepare();
    warmupChatWidgets(getChatEnvConfig().turnstileSiteKey, captchaHooks);
    return () => {
      isActive = false;
    };
  }, [isOpen]);
  return {
    turnstileHooks: captchaHooks,
    turnstileOpen: isTurnstileOpen,
    telegramSdk,
    retryTelegram,
  };
};
