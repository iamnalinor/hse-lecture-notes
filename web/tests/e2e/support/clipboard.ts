import type { Page } from "@playwright/test";

/**
WebKit does not grant clipboard-read through Playwright. Keep the native write
(including user activation and rejection) and record only successful payloads.
Install before navigation, so scripts that bind writeText also use the probe.
*/
export const observeClipboard = async (page: Page): Promise<void> => {
  if (page.context().browser()?.browserType().name() === "chromium") {
    await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
    return;
  }
  await page.addInitScript(() => {
    const { clipboard } = globalThis.navigator;
    const write = clipboard.writeText.bind(clipboard);
    const probe = Object.assign(globalThis, { lastClipboardWrite: "" });
    clipboard.writeText = async (text) => {
      await write(text);
      probe.lastClipboardWrite = text;
    };
  });
};

export const readClipboard = async (page: Page): Promise<string> =>
  await page.evaluate(async () => {
    const probe = globalThis as typeof globalThis & { lastClipboardWrite?: string };
    return probe.lastClipboardWrite ?? (await globalThis.navigator.clipboard.readText());
  });
