import { expect, type Page, test } from "@playwright/test";

import { mockSiteData } from "./support/site-data.ts";

const mockLecture = async (page: Page): Promise<void> => {
  await mockSiteData(page);
  await page.route("**/data/courses.json", (route) =>
    route.fulfill({
      json: {
        lectures: {
          algebra: [
            { date: "2026-09-03", lecture: 1, title: "Тестовая лекция", week_id: "01_test" },
          ],
        },
      },
    }),
  );
  await page.route("**/data/algebra/*/meta.json", (route) =>
    route.fulfill({
      json: {
        date_ru: "3 сентября",
        kind: "notes",
        lecture: 1,
        title: "Тестовая лекция",
        toc: [{ id: "section", level: 1, text: "Раздел" }],
      },
    }),
  );
  await page.route("**/data/algebra/*/fragment.html", (route) =>
    route.fulfill({
      body: '<section id="section"><h2>Раздел</h2><p>Текст.</p></section>',
      contentType: "text/html",
    }),
  );
};

/** Left and right edges of the content, without the side padding. */
const edges = async (page: Page, selector: string): Promise<readonly number[]> =>
  await page
    .locator(selector)
    .first()
    .evaluate((node) => {
      const { left, right } = node.getBoundingClientRect();
      const { paddingLeft, paddingRight } = getComputedStyle(node);
      return [
        Math.round(left + Number(paddingLeft.replace("px", ""))),
        Math.round(right - Number(paddingRight.replace("px", ""))),
      ];
    });

for (const width of [768, 1024, 1440, 1920]) {
  test.describe(`${String(width)} px`, () => {
    test.beforeEach(async ({ page }) => {
      await page.setViewportSize({ height: 900, width });
      await mockLecture(page);
    });

    for (const path of ["/", "/algebra/", "/programs/"]) {
      test(`${path} shares the footer's edges`, async ({ page }) => {
        await page.goto(path);
        await expect(page.locator("#content h1").first()).toBeVisible({ timeout: 15_000 });
        expect(await edges(page, "#content .max-w-page")).toEqual(
          await edges(page, "footer .max-w-page"),
        );
      });
    }

    test("a document with its contents shares the footer's edges", async ({ page }) => {
      await page.goto("/algebra/01_test/");
      await expect(page.locator("#section")).toBeVisible({ timeout: 15_000 });
      const [textLeft, textRight] = await edges(page, ".ai-grid > :last-child");
      const isTocShown = await page.locator(".ai-toc").isVisible();
      const left = isTocShown ? (await edges(page, ".ai-toc"))[0] : textLeft;
      expect([left, textRight]).toEqual(await edges(page, "footer .max-w-page"));
    });
  });
}
