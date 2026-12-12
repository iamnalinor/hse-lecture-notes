import { expect, test } from "@playwright/test";
import { env } from "node:process";

import { mockChat } from "./support/chat.ts";
import { mockSiteData } from "./support/site-data.ts";

test("the contest header closes chat and restores the notes header on Back", async ({ page }) => {
  await mockSiteData(page);
  await mockChat(page);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await page.getByTitle("Чат с ИИ").click();
  await expect(page.getByRole("textbox", { name: "Сообщение в чат" })).toBeVisible();
  const launch = page.locator("[data-contests-link]");
  await launch.press("Enter");
  await expect(page.locator("header[data-header-mode=contests]")).toBeVisible();
  await expect(page.locator("html")).not.toHaveClass(/ai-open/u);
  await expect(page.locator("[data-morph-ghosts]")).toHaveCount(0);
  await page.goBack();
  await expect(launch).toBeVisible();
});

if (env["PLAYWRIGHT_BASE_URL"]?.startsWith("http://localhost:") === true) {
  test("the local eJudge opens the catalog before a contest is selected", async ({ page }) => {
    await page.goto("/aiya/");
    await page.locator("[data-contests-link]").click();
    for (const title of ["BJ Full", "BJ Minimal", "BJ Closed"]) {
      await expect(page.getByText(title, { exact: true })).toBeVisible({ timeout: 15_000 });
    }
    await expect(page).toHaveURL(/\/ejudge\/$/u);
    await expect(page.locator('input[type="password"]')).toHaveCount(0);
    await page.reload();
    await expect(page.getByText("BJ Minimal", { exact: true })).toBeVisible({ timeout: 15_000 });
    await page.getByText("BJ Minimal", { exact: true }).click();
    await expect(page).toHaveURL(/contestId=2/u);
  });
}
