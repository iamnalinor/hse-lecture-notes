import type { Page } from "@playwright/test";

export const addScrollPanel = async (page: Page) => {
  await page.locator("body").evaluate((body) => {
    const panel = body.ownerDocument.createElement("div");
    panel.id = "scroll-probe";
    panel.style.cssText =
      "position:fixed;top:100px;left:100px;z-index:100;height:180px;width:200px;overflow:auto;background:var(--paper)";
    const content = body.ownerDocument.createElement("div");
    content.style.height = "500px";
    panel.append(content);
    body.append(panel);
  });
  return page.locator("#scroll-probe");
};
