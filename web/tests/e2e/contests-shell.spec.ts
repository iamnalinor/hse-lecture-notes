import { expect, type Page, test } from "@playwright/test";

import { mockSiteData } from "./support/site-data.ts";

/** Everything Better Judge brings: its chunks, the editor, the runner and the relay client. */
const BETTER_JUDGE_REQUEST =
  /better-judge|monaco|pyodide|browsercc|\/bj\/|libcurl|features\/contests\/(?!routes\.ts)/iu;

const open = async (page: Page, url: string): Promise<string[]> => {
  const requests: string[] = [];
  page.on("request", (request) => {
    requests.push(request.url());
  });
  await mockSiteData(page);
  // No real Turnstile and no real eJudge: the shell is checked without leaving the machine.
  await page.route(/challenges\.cloudflare\.com|contest\.solutions/u, (route) => route.abort());
  await page.goto(url);
  return requests;
};

const header = (page: Page) => page.locator("[data-site-header]");

test("a page of notes loads nothing of Better Judge", async ({ page }) => {
  const requests = await open(page, "/");
  await expect(header(page)).toHaveAttribute("data-mode", "site");
  await page.waitForLoadState("networkidle");
  expect(requests.filter((url) => BETTER_JUDGE_REQUEST.test(url))).toEqual([]);
});

test("the header morphs into the contests section and back without reloading the page", async ({
  page,
}) => {
  await open(page, "/");
  await page.evaluate(() => {
    Object.assign(globalThis, { shellMarker: 42 });
  });
  await page
    .getByRole("navigation", { name: "Разделы" })
    .getByRole("link", { name: "ejudge" })
    .click();
  await expect(page).toHaveURL(/\/ejudge\/$/u);
  await expect(header(page)).toHaveAttribute("data-mode", "contests");
  await expect(header(page)).toHaveAttribute("data-phase", "idle");
  await expect(header(page).getByText("Better Judge")).toBeVisible();
  await expect(page).toHaveTitle(/^Контесты/u);
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", "noindex");
  await expect(page.getByRole("navigation", { name: "Разделы" })).toHaveCount(0);

  await header(page)
    .getByRole("link", { name: /Конспекты ПИ ФКН/u })
    .click();
  await expect(header(page)).toHaveAttribute("data-mode", "site");
  await expect(header(page)).toHaveAttribute("data-phase", "idle");
  await expect(page).not.toHaveTitle(/^Контесты/u);
  expect(await page.evaluate(() => String(Reflect.get(globalThis, "shellMarker")))).toBe("42");
});

test("a direct link to the section opens it already in place", async ({ page }) => {
  await open(page, "/ejudge/login");
  await expect(header(page)).toHaveAttribute("data-mode", "contests");
  await expect(header(page)).toHaveAttribute("data-phase", "idle");
  await expect(header(page).getByText("Better Judge")).toBeVisible();
});

test("the theme is one for the notes and the contests", async ({ page }) => {
  await open(page, "/");
  await page.getByRole("button", { name: "Темная тема" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.getByRole("link", { name: "ejudge" }).first().click();
  await expect(header(page)).toHaveAttribute("data-mode", "contests");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect(page.getByRole("button", { name: "Светлая тема" })).toBeVisible();
});

test("the entry stays reachable on a phone and the header does not overflow", async ({ page }) => {
  await page.setViewportSize({ height: 740, width: 320 });
  await open(page, "/");
  const entry = page.getByRole("link", { name: "ejudge" });
  await expect(entry).toBeVisible();
  await entry.click();
  await expect(header(page)).toHaveAttribute("data-mode", "contests");
  await expect(header(page)).toHaveAttribute("data-phase", "idle");
  const overflow = await page
    .locator("html")
    .evaluate((html) => html.scrollWidth - html.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});

test("the course of algorithms offers the section too", async ({ page }) => {
  await open(page, "/aiya/");
  await page.getByRole("link", { name: "Контесты · ejudge" }).click();
  await expect(page).toHaveURL(/\/ejudge\/$/u);
});
