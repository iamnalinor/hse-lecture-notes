import { expect, test } from "@playwright/test";

import { mockSiteData } from "./support/site-data.ts";

test("group select keeps form steady on error, scrolls selected item into view, and stays on screen on rotation", async ({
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

  // Closed field accepts Home, End and typed digits.
  await page.keyboard.press("Home");
  await expect(field).toHaveText("БПИ261");
  await page.keyboard.press("End");
  await expect(field).toHaveText("БПИ2610");
  await page.keyboard.press("Home");
  await page.keyboard.type("10");
  await expect(field).toHaveText("БПИ2610");

  // Reopening with the last option selected keeps the focused row visible inside the dialog (including Firefox).
  await field.click();
  const dialog = page.locator('dialog[open][data-sheet="menu"]');
  const last = dialog.getByRole("option", { name: "БПИ2610" });
  await expect(last).toBeFocused();
  const dialogBox = await dialog.boundingBox();
  const lastBox = await last.boundingBox();
  if (dialogBox === null || lastBox === null) {
    throw new Error("Open dialog or selected option has no bounding box");
  }
  expect(dialogBox.y).toBeGreaterThanOrEqual(0);
  expect(dialogBox.y + dialogBox.height).toBeLessThanOrEqual(640);
  expect(lastBox.y).toBeGreaterThanOrEqual(dialogBox.y);
  expect(lastBox.y + lastBox.height).toBeLessThanOrEqual(dialogBox.y + dialogBox.height + 1);
  await page.keyboard.press("Escape");

  // Rotating from portrait phone sheet to landscape desktop menu repositions the open menu inside the viewport.
  await page.setViewportSize({ width: 390, height: 844 });
  await field.click();
  await expect(dialog).toBeVisible();
  await page.setViewportSize({ width: 844, height: 390 });
  await expect
    .poll(async () => {
      const box = await dialog.boundingBox();
      return (
        box !== null && box.y >= 0 && box.height > 0 && box.y + box.height <= 390 && box.x >= 0
      );
    })
    .toBe(true);
});
