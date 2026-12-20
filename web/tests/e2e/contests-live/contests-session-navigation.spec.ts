import { expect, test } from "@playwright/test";

import { mockSiteData } from "../support/site-data.ts";
import { lecturePath, mockLectureData } from "./support/lecture-fixtures.ts";
import { loginContestAccount } from "./support/login.ts";

test.describe(() => {
  // The stand's dev server never registers the worker; blocking keeps the site-data fixtures in charge.
  test.use({ serviceWorkers: "block" });

  test("one local account login opens the catalog in another tab and survives reload", async ({
    page,
  }) => {
    await loginContestAccount(page, "course");
    await expect(page).toHaveURL(/\/ejudge\/?$/u);
    const other = await page.context().newPage();
    try {
      await mockSiteData(other);
      await other.goto("/ejudge/");
      await expect(other.getByText("BJ Full", { exact: true })).toBeVisible();
      await expect(other.locator('input[type="password"]')).toHaveCount(0);
    } finally {
      await other.close();
    }
    await page.reload();
    await page.getByRole("link", { name: "BJ Minimal", exact: true }).click();
    await expect(page).toHaveURL(/\/ejudge\/contests\/2(?:\/|$)/u);
    await expect(page.locator('input[type="password"]')).toHaveCount(0);
  });

  test("leaving to a lecture and coming back keeps the session and the document", async ({
    page,
  }) => {
    test.setTimeout(180_000);
    // The login's generic fixtures go first: the lecture routes below must take precedence.
    await loginContestAccount(page);
    await mockLectureData(page);

    // A full load of the lecture page starts a fresh document; the saved account is not asked to sign in.
    await page.goto(lecturePath);
    await expect(page.getByRole("heading", { name: "Живая лекция" })).toBeVisible({
      timeout: 30_000,
    });
    // `performance.timeOrigin` is unique per document load and survives in-page navigation only.
    const documentOrigin = async (): Promise<number> =>
      await page.evaluate(() => globalThis.performance.timeOrigin);
    const originAtLecture = await documentOrigin();

    // Lecture → contests through the entry button: no second sign-in, the account still holds its catalog.
    await page.locator("[data-contests-link]").click();
    await expect(page.getByRole("link", { name: "BJ Full", exact: true })).toBeVisible({
      timeout: 30_000,
    });
    await expect(page.locator('input[type="password"]')).toHaveCount(0);
    expect(await documentOrigin(), "the document survived the trip back").toBe(originAtLecture);

    // The session is alive in memory: the contest opens without the login form.
    await page.getByRole("link", { name: "BJ Full", exact: true }).click();
    await expect(page.getByRole("navigation", { name: "Разделы контеста" })).toBeVisible({
      timeout: 30_000,
    });
    await expect(page.locator('input[type="password"]')).toHaveCount(0);
    expect(await documentOrigin(), "the document survived opening the contest").toBe(
      originAtLecture,
    );
  });
});
