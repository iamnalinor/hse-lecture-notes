import { expect, type Page } from "@playwright/test";

import { mockSiteData } from "../../support/site-data.ts";
import { seedUser } from "./seed.ts";

/** The only account these tests use; its credentials come from the eJudge seed, not from anywhere else. */
const LOGIN = "bj-alice";

/**
Signs in through the real chain (the login POST goes through the relay Worker to eJudge) and resolves once
the catalog lists the seeded contests, so every test starts from the signed-in catalog screen. The site's
catalog data stays an HTTP fixture: only the contests requests run against the live chain.
*/
export const loginContestAccount = async (
  page: Page,
  entry: "catalog" | "course" = "catalog",
): Promise<void> => {
  const user = seedUser(LOGIN);
  await mockSiteData(page);
  if (entry === "course") {
    await page.goto("/aiya/");
    await page.locator("[data-contests-link]").click();
    await expect(page.locator('input[name="username"]')).toBeVisible();
    await expect(page.getByText("BJ Full", { exact: true })).toHaveCount(0);
  } else {
    await page.goto("/ejudge/");
  }
  await page.locator('input[name="username"]').fill(user.login);
  await page.locator('input[name="password"]').fill(user.password);
  await page.getByRole("button", { name: "Войти", exact: true }).click();
  await expect(page.getByText("BJ Full", { exact: true })).toBeVisible({ timeout: 60_000 });
};
