import { captchaHooks } from "#web/shared/captcha/captcha-hooks.ts";

import type { WsproxyTransport } from "./wsproxy/contract.ts";

import { createHseRelayAccessResolver } from "./wsproxy/allowance.ts";
import { createWsproxyTransport } from "./wsproxy/transport.ts";

/**
The browser reaches eJudge through the HSE relay. The allowance (Turnstile, the one the chat asks for) comes as
a first-party cookie, so no secret is in the relay's address. `libcurl.js` is served unmodified from `bj/curl/`.
The relay's address is read on the first request, not when the section opens: without it the section still
opens, and the failed request names the missing setting.
*/
export const createContestTransport = (): WsproxyTransport => {
  const state: { resolve?: ReturnType<typeof createHseRelayAccessResolver> } = {};
  return createWsproxyTransport({
    assetsBaseUrl: `${import.meta.env.BASE_URL}bj/curl/`,
    wsUrl: async (signal) => {
      state.resolve ??= createHseRelayAccessResolver({ hooks: captchaHooks });
      return await state.resolve(signal);
    },
  });
};
