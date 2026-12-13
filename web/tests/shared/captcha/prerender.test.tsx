import { renderToString } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

describe("server render with the captcha configured", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it("does not touch the document: the dialog and the chat shell render to markup", async () => {
    vi.stubEnv("VITE_CHAT_API_URL", "https://chat.example.test");
    vi.stubEnv("VITE_TURNSTILE_SITE_KEY", "1x00000000000000000000AA");
    vi.stubEnv("VITE_TELEGRAM_CLIENT_ID", "1");
    vi.resetModules();
    const { CaptchaHost } = await import("#web/shared/captcha/captcha-host.tsx");
    // A server has neither of these: rendering must not reach for them.
    vi.stubGlobal("document", undefined);
    vi.stubGlobal("window", undefined);
    expect(() => renderToString(<CaptchaHost />)).not.toThrow();
    const { TurnstileModal } = await import("#web/shared/captcha/turnstile-modal.tsx");
    expect(() =>
      renderToString(<TurnstileModal cancelTurnstile={() => undefined} turnstileOpen />),
    ).not.toThrow();
  });
});
