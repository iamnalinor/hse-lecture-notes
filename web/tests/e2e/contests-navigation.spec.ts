import { expect, test } from "@playwright/test";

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
