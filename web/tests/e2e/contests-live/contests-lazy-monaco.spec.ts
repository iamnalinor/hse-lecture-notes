import { expect, test } from "@playwright/test";

import { mockSiteData } from "../support/site-data.ts";
import { previewUrl } from "./support/ports.ts";

/**
Better Judge and Monaco ship only in the `assets/bj/` directory (`vite.config.ts` keeps the directory name
stable while file hashes change), the runner and libcurl in `bj/runner/` and `bj/curl/`.
*/
const BETTER_JUDGE_CHUNK = /\/assets\/bj\/|\/bj\/(?:runner|curl)\/|libcurl|monaco/u;

test.describe(() => {
  test.use({ serviceWorkers: "block" });

  test("Better Judge code loads on entering the section, not on hovering its link", async ({
    page,
  }) => {
    const requested: string[] = [];
    page.on("request", (request) => {
      requested.push(request.url());
    });
    await mockSiteData(page);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto(`${previewUrl}/`);
    const entry = page.locator("[data-contests-link]");
    await expect(entry).toBeVisible();
    await entry.hover();
    await entry.focus();
    // A preload would have started by the time the network settles.
    await page.waitForLoadState("networkidle");
    const beforeEntry = requested.filter((url) => BETTER_JUDGE_CHUNK.test(url));
    expect(beforeEntry, "Better Judge loaded before entering the section").toEqual([]);

    // The waiter goes first: the request can complete within the click itself.
    const chunk = page.waitForRequest((request) => BETTER_JUDGE_CHUNK.test(request.url()), {
      timeout: 20_000,
    });
    await entry.click();
    await chunk;
  });
});
