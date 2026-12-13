import { expect, test } from "@playwright/test";

import { mockSiteData } from "../support/site-data.ts";
import { lecturePath, mockLectureData } from "./support/lecture-fixtures.ts";
import { previewUrl } from "./support/ports.ts";

/**
Better Judge's code lives in its own chunks (`assets/bj/` in `vite.config.ts`), the runner and libcurl
assets in `bj/runner/` and `bj/curl/`. Nothing of the reader's first download may match these paths.
*/
const BETTER_JUDGE_RESOURCE = /\/assets\/bj\/|\/bj\/(?:runner|curl)\/|libcurl|monaco/u;

test.describe("a lecture page keeps Better Judge out of its requests", () => {
  // The worker is not registered in the dev server; the checks below run against the production preview.
  test.use({ serviceWorkers: "block" });

  test("every request of an open lecture is Better Judge free", async ({ page }) => {
    const requested: string[] = [];
    page.on("request", (request) => {
      requested.push(request.url());
    });
    await mockSiteData(page);
    await mockLectureData(page);
    await page.goto(lecturePath);
    await expect(page.getByRole("heading", { name: "Живая лекция" })).toBeVisible();
    expect(requested).not.toEqual([]);
    const leaked = requested.filter((url) => BETTER_JUDGE_RESOURCE.test(url));
    expect(leaked, "Better Judge resources loaded on a lecture page").toEqual([]);
  });
});

test.describe("the offline package of a lecture reader stays Better Judge free", () => {
  test("the installed service worker precaches no Better Judge file", async ({ page }) => {
    await page.goto(`${previewUrl}/`);
    await expect
      .poll(
        async () =>
          await page.evaluate(() => globalThis.navigator.serviceWorker.controller !== null),
      )
      .toBe(true);
    const cachedUrls = (): Promise<string[]> =>
      page.evaluate(async () => {
        await globalThis.navigator.serviceWorker.ready;
        const names = await globalThis.caches.keys();
        const caches = await Promise.all(
          names.map(async (name) => await globalThis.caches.open(name)),
        );
        const keyLists = await Promise.all(caches.map(async (cache) => await cache.keys()));
        return keyLists.flat().map((request) => request.url);
      });
    await expect.poll(async () => (await cachedUrls()).length).toBeGreaterThan(0);
    const urls = await cachedUrls();
    expect(urls.filter((url) => BETTER_JUDGE_RESOURCE.test(url))).toEqual([]);

    const manifest = (await (
      await page.request.get(`${previewUrl}/offline-manifest.json`)
    ).json()) as {
      precache: readonly string[];
      files: Readonly<Record<string, string>>;
    };
    // Runner and libcurl assets exist in the build (and in `files`); neither the precache nor the cache may carry them.
    expect(manifest.precache.length, "the precache is present").toBeGreaterThan(0);
    expect(manifest.precache.filter((file) => BETTER_JUDGE_RESOURCE.test(file))).toEqual([]);
  });
});
