import { expect, type Page, test } from "@playwright/test";

import { mockSiteData } from "./support/site-data.ts";

const HEADINGS = ["О курсе", "Материалы", "Подготовка", "Источники"] as const;

const open = async (page: Page, width: number, course: string): Promise<void> => {
  await page.setViewportSize({ height: 900, width });
  await mockSiteData(page);
  await page.route("**/data/courses.json", (route) =>
    route.fulfill({
      json: {
        lectures: {
          [course]: [
            { date: "2026-09-03", lecture: 1, title: "Тестовая лекция", week_id: "01_test" },
          ],
        },
        preps: { [course]: [{ id: "kr1", title: "Подготовка к КР-1" }] },
        programs: [course],
      },
    }),
  );
  await page.goto(`/${course}/`);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible({ timeout: 15_000 });
};

const box = async (page: Page, name: string) => {
  const bounds = await page.getByRole("heading", { exact: true, level: 2, name }).boundingBox();
  if (bounds === null) {
    throw new Error(`no box of ${name}`);
  }
  return bounds;
};

// `aiya` has the tallest header (a name of two lines), `cpp` the shortest: the columns must not push each other.
for (const course of ["aiya", "cpp"]) {
  for (const width of [1024, 1440]) {
    test(`/${course}/ at ${String(width)} px has the side column`, async ({ page }) => {
      await open(page, width, course);
      const lectures = await box(page, "Лекции");
      const button = await page.getByRole("link", { name: /Читать лекцию/u }).boundingBox();
      expect(lectures.y - ((button?.y ?? 0) + (button?.height ?? 0))).toBeCloseTo(48, 0);
      const headings = await Promise.all(HEADINGS.map((name) => box(page, name)));
      expect(headings.map(({ y }) => y)).toEqual(
        headings.map(({ y }) => y).toSorted((a, b) => a - b),
      );
      for (const { x } of headings) {
        expect(x).toBeGreaterThan(lectures.x + lectures.width);
      }
      const prep = await page.getByRole("navigation", { name: "Подготовка" }).boundingBox();
      const sources = await box(page, "Источники");
      expect(sources.y - ((prep?.y ?? 0) + (prep?.height ?? 0))).toBeCloseTo(32, 0);
      expect(await page.evaluate(() => globalThis.document.documentElement.scrollWidth)).toBe(
        width,
      );
    });
  }
}

test("a phone has one flow: the button, the materials, the preps, the lectures, the sources", async ({
  page,
}) => {
  await open(page, 390, "algebra");
  await expect(page.getByRole("heading", { name: "О курсе" })).toBeHidden();
  await expect(page.getByRole("heading", { exact: true, name: "Материалы" })).toBeHidden();
  const links = ["Читать лекцию", "Теория"].map((name) =>
    page.locator("#content").getByRole("link", { name }).first().boundingBox(),
  );
  const places = [
    ...(await Promise.all(links)).map((bounds) => bounds?.y ?? 0),
    ...(
      await Promise.all(["Подготовка", "Лекции", "Источники"].map((name) => box(page, name)))
    ).map(({ y }) => y),
  ];
  expect(places).toEqual(places.toSorted((a, b) => a - b));
  expect(await page.evaluate(() => globalThis.document.documentElement.scrollWidth)).toBe(390);
});
