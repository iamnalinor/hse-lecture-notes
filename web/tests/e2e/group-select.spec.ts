import { expect, type Locator, test } from "@playwright/test";

import { mockSiteData } from "./support/site-data.ts";

const expectRowVisibleInside = async (
  dialog: Locator,
  row: Locator,
  viewportHeight: number,
): Promise<void> => {
  await expect
    .poll(async () => {
      const dialogBox = await dialog.boundingBox();
      const rowBox = await row.boundingBox();
      return (
        dialogBox !== null &&
        rowBox !== null &&
        dialogBox.y >= 0 &&
        dialogBox.height > 0 &&
        dialogBox.y + dialogBox.height <= viewportHeight &&
        rowBox.y >= dialogBox.y - 1 &&
        rowBox.y + rowBox.height <= dialogBox.y + dialogBox.height + 1
      );
    })
    .toBe(true);
};

test("group select keeps form steady on error, scrolls selected item into view, and keeps focus visible on rotation", async ({
  page,
}) => {
  await mockSiteData(page);
  await page.setViewportSize({ width: 1280, height: 640 });
  await page.goto("/grades/");

  const name = page.getByRole("textbox", { name: "Фамилия, имя и отчество" });
  const field = page.getByRole("combobox", { name: "Группа" });
  await expect(field).toBeVisible();

  const beforeBox = await field.boundingBox();
  if (beforeBox === null) {
    throw new Error("Group field has no bounding box");
  }

  await name.fill("Иванов Иван");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("alert")).toHaveText("Выбери группу.");
  await expect(field).toBeFocused();
  const afterBox = await field.boundingBox();
  expect(afterBox?.y).toBeCloseTo(beforeBox.y, 0);

  // Closed field accepts Home, End, typed digits and Alt+ArrowDown.
  await page.keyboard.press("Home");
  await expect(field).toHaveText("БПИ261");
  await page.keyboard.press("End");
  await expect(field).toHaveText("БПИ2610");
  await page.keyboard.press("Home");
  await page.keyboard.type("10");
  await expect(field).toHaveText("БПИ2610");
  await page.keyboard.press("Home");
  await page.keyboard.press("Alt+ArrowDown");

  // Pick БПИ2610 inside the open menu, then reopen and verify it stays visible (including Firefox).
  const dialog = page.locator('dialog[open][data-sheet="menu"]');
  const last = dialog.getByRole("option", { name: "БПИ2610" });
  await page.keyboard.press("End");
  await expect(last).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(field).toHaveText("БПИ2610");

  await field.click();
  await expect(last).toBeFocused();
  await expectRowVisibleInside(dialog, last, 640);
  await page.keyboard.press("Escape");

  // Rotating from portrait phone sheet to landscape desktop menu keeps both dialog and focused БПИ2610 visible.
  await page.setViewportSize({ width: 390, height: 844 });
  await field.click();
  await expect(last).toBeFocused();
  await page.setViewportSize({ width: 844, height: 390 });
  await expect(last).toBeFocused();
  await expectRowVisibleInside(dialog, last, 390);

  // If a tiny resize pushes the anchor off-screen, the menu closes instead of leaving the focused row outside.
  await page.setViewportSize({ width: 844, height: 240 });
  await expect(dialog).toBeHidden();
});

const PUD_COURSES = [
  {
    credits: 8,
    hasGrading: true,
    id: "algebra",
    modules: [1, 4],
    status: "обязательный",
    title: "Алгебра",
  },
  {
    credits: 8,
    hasGrading: true,
    id: "calculus",
    modules: [1, 4],
    status: "обязательный",
    title: "Математический анализ",
  },
];

const ALGEBRA_PUD = {
  card: "https://www.hse.ru/ba/se/courses/1163594066.html",
  credits: 8,
  grading: [
    {
      elements: Array.from({ length: 8 }, (_, index) => ({
        name: `КР-${String(index + 1)}`,
        weight: 0.125,
        when: "модуль 1",
      })),
      modules: [1, 2],
      rounding: "Арифметическое",
      rounding_by_default: true,
      rounding_mode: "arithmetic",
    },
  ],
  id: "algebra",
  modules: [1, 4],
  status: "обязательный",
  teachers: [{ lecturer: true, name: "Михайлец Екатерина Викторовна" }],
  title: "Алгебра",
};

test("calculator course menu stays inside the viewport or closes when the title scrolls out of view", async ({
  page,
}) => {
  await mockSiteData(page);
  // Without a study plan the picker lists all courses in one block instead of filtering them by curriculum ids.
  await page.route("**/data/curriculum.json", async (route) => {
    await route.fulfill({ status: 404 });
  });
  await page.route("**/data/pud/index.json", async (route) => {
    await route.fulfill({ json: PUD_COURSES, status: 200 });
  });
  await page.route("**/data/pud/algebra.json", async (route) => {
    await route.fulfill({ json: ALGEBRA_PUD, status: 200 });
  });
  await page.setViewportSize({ width: 844, height: 390 });
  await page.goto("/grades/calculator/algebra/");

  const trigger = page.getByRole("button", { name: "Курс: Алгебра" });
  await expect(trigger).toBeVisible();
  await trigger.click();

  const dialog = page.locator('dialog[open][data-sheet="menu"]');
  await expect(dialog.getByRole("link", { name: "Алгебра" })).toBeVisible();
  await expect(dialog.getByRole("link", { name: "Математический анализ" })).toBeVisible();

  // Scroll until the title's bottom edge sits just inside the top of the window: the menu clamps to EDGE (12 px).
  const triggerBox = await trigger.boundingBox();
  if (triggerBox === null) {
    throw new Error("Course trigger has no bounding box");
  }
  const partialY = Math.max(0, Math.round(triggerBox.y + triggerBox.height - 2));
  await page.evaluate((y) => {
    globalThis.scrollTo(0, y);
  }, partialY);
  await expect(dialog).toBeVisible();
  await expect
    .poll(async () => {
      const box = await dialog.boundingBox();
      return box !== null && Math.round(box.y) === 12 && box.y + box.height <= 390;
    })
    .toBe(true);

  // Scroll the title completely past the top edge: the menu closes instead of drifting above y=0.
  await page.evaluate(() => {
    globalThis.scrollTo(0, 400);
  });
  await expect(dialog).toBeHidden();
});

/** Not `boundingBox`: the menu is scaled while it opens. */
const layoutSize = async (button: Locator): Promise<readonly number[]> =>
  await button.evaluate((element: HTMLElement) => [element.offsetWidth, element.offsetHeight]);

test("calculator course menu moves focus across loading, error retry, and loaded states", async ({
  page,
}) => {
  await mockSiteData(page);
  await page.route("**/data/curriculum.json", async (route) => {
    await route.fulfill({ status: 404 });
  });
  await page.route("**/data/pud/algebra.json", async (route) => {
    await route.fulfill({ json: ALGEBRA_PUD, status: 200 });
  });

  // The loader of the route waits for the first answer, the opened page asks again, «Повторить» asks last.
  const pageAttempt = Promise.withResolvers<undefined>();
  const retryAttempt = Promise.withResolvers<undefined>();
  let indexRequests = 0;
  await page.route("**/data/pud/index.json", async (route) => {
    indexRequests += 1;
    if (indexRequests <= 2) {
      if (indexRequests === 2) {
        await pageAttempt.promise;
      }
      await route.fulfill({ body: "down", status: 503 });
      return;
    }
    await retryAttempt.promise;
    await route.fulfill({ json: PUD_COURSES, status: 200 });
  });

  await page.setViewportSize({ width: 844, height: 640 });
  await page.goto("/grades/calculator/algebra/");

  const trigger = page.getByRole("button", { name: "Курс: Алгебра" });
  await expect(trigger).toBeVisible();
  await trigger.click();

  const dialog = page.locator('dialog[open][data-sheet="menu"]');
  await expect(dialog.getByRole("status")).toHaveText("Загружаем список курсов…");

  // Once the load fails, the error alert appears and focus moves from <dialog> to «Повторить».
  pageAttempt.resolve(undefined);
  const retry = dialog.getByRole("button", { name: "Повторить" });
  await expect(dialog.getByRole("alert")).toContainText("HTTP 503");
  await expect(retry).toBeFocused();
  const idleSize = await layoutSize(retry);

  // Clicking «Повторить» keeps the button mounted, focused, disabled, and busy instead of flickering back to loading.
  await retry.click();
  await expect(retry).toBeDisabled();
  await expect(retry).toHaveAttribute("aria-busy", "true");
  await expect(retry).toBeFocused();
  await expect(dialog.getByText("Загружаем список курсов…")).toHaveCount(0);
  expect(await layoutSize(retry)).toEqual(idleSize);

  // Once the retry succeeds, focus moves onto the active course link inside the open menu.
  retryAttempt.resolve(undefined);
  const activeCourse = dialog.getByRole("link", { name: "Алгебра" });
  await expect(activeCourse).toBeVisible();
  await expect(activeCourse).toBeFocused();
});
