import { expect, type Page, test } from "@playwright/test";

import { mockSiteData } from "./support/site-data.ts";

const FIRST = "/algebra/01_test";
const SECOND = "/algebra/02_test";

const openLecture = async (page: Page): Promise<void> => {
  await mockSiteData(page);
  await page.route("**/data/courses.json", (route) =>
    route.fulfill({
      json: {
        lectures: {
          algebra: [1, 2].map((lecture) => ({
            date: "2026-09-03",
            lecture,
            title: `Тестовая лекция ${String(lecture)}`,
            week_id: `0${String(lecture)}_test`,
          })),
        },
      },
    }),
  );
  await page.route("**/data/algebra/*/meta.json", (route) =>
    route.fulfill({
      json: {
        date_ru: "3 сентября",
        kind: "notes",
        lecture: route.request().url().includes(FIRST) ? 1 : 2,
        title: "Тестовая лекция",
        toc: [{ id: "section", level: 1, text: "Раздел" }],
      },
    }),
  );
  await page.route("**/data/algebra/*/fragment.html", (route) =>
    route.fulfill({
      body: '<section id="section" style="min-height: 1200px"><h2>Раздел</h2></section>',
      contentType: "text/html",
    }),
  );
  await page.goto(FIRST);
  await expect(page.getByRole("heading", { name: "Тестовая лекция" })).toBeVisible();
};

const countViewTransitions = async (page: Page): Promise<void> => {
  await page.addInitScript(() => {
    const start = document.startViewTransition.bind(document);
    document.startViewTransition = (update) => {
      const { dataset } = document.documentElement;
      dataset["testTransitions"] = String(Number(dataset["testTransitions"] ?? 0) + 1);
      return start(update);
    };
  });
};

test.use({ colorScheme: "light", reducedMotion: "no-preference" });

test.describe("phone header", () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { height: 740, width: 390 } });

  test("changing theme plays the reveal and keeps the scrolled header pinned with a shorter viewport", async ({
    page,
  }) => {
    await countViewTransitions(page);
    await openLecture(page);
    await page.evaluate(() => {
      globalThis.scrollTo(0, 500);
    });
    await expect
      .poll(async () => await page.evaluate(() => globalThis.scrollY))
      .toBeGreaterThan(100);
    await page.getByRole("button", { name: "Темная тема" }).tap();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    await expect(page.locator("html")).toHaveAttribute("data-test-transitions", "1");
    await expect
      .poll(async () => (await page.locator("[data-site-header]").boundingBox())?.y)
      .toBe(0);
  });
});

test("a burst of theme activations starts only one desktop transition", async ({ page }) => {
  const errors: Error[] = [];
  page.on("pageerror", (error) => {
    errors.push(error);
  });
  await countViewTransitions(page);
  await openLecture(page);
  await page.getByRole("button", { name: "Темная тема" }).evaluate((button) => {
    for (let i = 0; i < 12; i++) {
      button.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    }
  });
  await expect(page.locator("html")).toHaveAttribute("data-test-transitions", "1");
  const light = page.getByRole("button", { name: "Светлая тема" });
  await expect(light).toBeEnabled();
  await light.click();
  await expect(page.getByRole("button", { name: "Темная тема" })).toBeEnabled();
  expect(errors).toEqual([]);
});

test("neighbor arrows and cards open lectures without a return bar", async ({ page }) => {
  await openLecture(page);
  const returnBar = page.getByRole("complementary", { name: "Возврат" });
  await page.getByRole("link", { name: /^Следующая: лекция 2/u }).click();
  await expect(page).toHaveURL(SECOND);
  await expect(returnBar).toHaveCount(0);
  await page.getByRole("navigation", { name: "Соседние лекции" }).getByRole("link").click();
  await expect(page).toHaveURL(FIRST);
  await expect(page.locator("[data-page]")).toHaveCSS("opacity", "1");
  await expect(returnBar).toHaveCount(0);
});
