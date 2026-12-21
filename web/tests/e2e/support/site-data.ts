import type { Page } from "@playwright/test";

import { siteData } from "../../../scripts/integrity/site-data.ts";

/** Every content request is intercepted: E2E never depends on locally generated notes. */
export const mockSiteData = async (page: Page, basePath = ""): Promise<void> => {
  await page.route("**/data/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    const data = path.startsWith(basePath) ? siteData[path.slice(basePath.length)] : undefined;
    if (data === undefined) {
      await route.fulfill({ status: 404, body: "Missing E2E content fixture" });
      return;
    }
    await route.fulfill({ status: 200, json: data });
  });
};
