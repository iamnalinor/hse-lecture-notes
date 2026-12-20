import { expect, it } from "vitest";

import copy from "../../public/vendor/telegram-login.js?raw";
import { pinTelegramOrigin } from "../../scripts/vendor-patches.ts";

it("pins the Telegram OAuth origin that the copy would otherwise take from its own URL", () => {
  const upstream = [
    "function getScriptOrigin(a, b) { return document.currentScript.src; }",
    "var OIDC_ORIGIN = getScriptOrigin('https://oauth.telegram.org', 'https://oauth.tg.dev');",
    "var OIDC_URL = OIDC_ORIGIN + '/auth';",
    "openPopup(options, callback);",
  ].join("\n");
  const pinned = pinTelegramOrigin(upstream);
  expect(pinned).toContain("var OIDC_ORIGIN = 'https://oauth.telegram.org';");
  expect(pinned).toContain("callback({error: 'connection_failed'})");
  expect(() => pinTelegramOrigin(upstream.replace("openPopup", "newPopup"))).toThrow(
    "auth call changed",
  );
  expect(pinned).not.toContain("OIDC_ORIGIN = getScriptOrigin");
  expect(() => pinTelegramOrigin("var OIDC_ORIGIN = location.origin;")).toThrow(
    "OAuth origin line changed",
  );
});

it("the committed copy uses the pinned origin", () => {
  expect(copy).toContain("callback({error: 'connection_failed'})");
  expect(copy).toContain("var OIDC_ORIGIN = 'https://oauth.telegram.org';");
});
