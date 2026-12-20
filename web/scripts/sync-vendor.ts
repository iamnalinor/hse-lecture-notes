/**
Third-party scripts are served from the site origin as committed copies, so both copies
are covered by SHA256SUMS. Turnstile still loads from Cloudflare. A weekly workflow runs this and opens a
PR with the diff; the build never downloads them.
*/
import { fileURLToPath } from "node:url";

import { pinTelegramOrigin } from "./vendor-patches.ts";

const VENDOR = {
  "gtag.js": { url: "https://www.googletagmanager.com/gtag/js?id=G-0FYSMRT6KK", patch: String },
  "telegram-login.js": {
    url: "https://oauth.telegram.org/js/telegram-login.js",
    patch: pinTelegramOrigin,
  },
} as const;

if (import.meta.main) {
  const dir = fileURLToPath(new URL("../public/vendor/", import.meta.url));
  for (const [file, { url, patch }] of Object.entries(VENDOR)) {
    const response = await fetch(url, { signal: AbortSignal.timeout(30_000) });
    const type = response.headers.get("content-type") ?? "";
    if (!response.ok || !/javascript/iu.test(type)) {
      throw new Error(`${url}: HTTP ${String(response.status)}, ${type}`);
    }
    const body = await response.text();
    if (body.length < 1000 || body.length > 2 * 1024 ** 2) {
      throw new Error(`${url}: unexpected size ${String(body.length)}`);
    }
    await Bun.write(dir + file, patch(body));
    console.log(`public/vendor/${file}: ${String(body.length)} bytes`);
  }
}
