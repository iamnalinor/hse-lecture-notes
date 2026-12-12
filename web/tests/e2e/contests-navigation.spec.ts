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

if (env["PLAYWRIGHT_BASE_URL"] === "http://localhost:4181" && env["BJ_DOCKER_LOGIN"] === "1") {
  test("one local account login opens the catalog and survives reload", async ({ page }) => {
    await page.goto("/aiya/");
    await page.locator("[data-contests-link]").click();
    await expect(page.locator('input[name="username"]')).toBeVisible();
    await expect(page.getByText("BJ Full", { exact: true })).toHaveCount(0);
    await page.locator('input[name="username"]').fill("bj-alice");
    await page.locator('input[name="password"]').fill("test-only-alice");
    await page.getByRole("button", { name: "Войти", exact: true }).click();
    await expect(page.getByText("BJ Full", { exact: true })).toBeVisible({ timeout: 30_000 });
    await expect(page).toHaveURL(/\/ejudge\/?$/u);
    const other = await page.context().newPage();
    try {
      await other.goto("/ejudge/");
      await expect(other.getByText("BJ Full", { exact: true })).toBeVisible({ timeout: 15_000 });
      await expect(other.locator('input[type="password"]')).toHaveCount(0);
    } finally {
      await other.close();
    }
    await page.reload();
    await expect(page.getByText("BJ Minimal", { exact: true })).toBeVisible({ timeout: 15_000 });
    await page.getByText("BJ Minimal", { exact: true }).click();
    await expect(page).toHaveURL(/\/ejudge\/2(?:\/|$)/u);
    await expect(page.locator('input[type="password"]')).toHaveCount(0);
  });
}

test("phones keep the course entry without an eJudge button in the header", async ({ page }) => {
  await mockSiteData(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  const button = page.locator("header [data-contests-link]");
  await expect(button).toBeHidden();
  await page.goto("/aiya/");
  await expect(button).toBeHidden();
  await expect(page.getByRole("link", { name: "Контесты", exact: true })).toBeVisible();
  await page.setViewportSize({ width: 1280, height: 850 });
  await expect(button).toBeVisible();
});

test("the login footnote opens the eJudge section of the current HSE README", async ({ page }) => {
  await mockSiteData(page);
  await page.goto("/ejudge/login");
  await expect(page.getByRole("link", { name: "Подробнее", exact: true })).toHaveAttribute(
    "href",
    "https://github.com/iamnalinor/hse-lecture-notes#ejudge",
  );
});

test("the site mark leaves eJudge before the optional study plan arrives", async ({ page }) => {
  await mockSiteData(page);
  const plan = Promise.withResolvers<boolean>();
  await page.route("**/data/curriculum.json", async (route) => {
    await plan.promise;
    await route.fulfill({ status: 404 });
  });
  await page.goto("/ejudge/login");
  await expect(page.getByRole("button", { name: "Войти", exact: true })).toBeVisible();
  try {
    await page.getByRole("link", { name: "Конспекты ПИ ФКН", exact: true }).click();
    await expect(page).toHaveURL("/");
    await expect(page.getByRole("heading", { name: "Курсы", exact: true })).toBeVisible();
  } finally {
    plan.resolve(true);
  }
  await page.goBack();
  await expect(page.getByRole("button", { name: "Войти", exact: true })).toBeVisible();
});
