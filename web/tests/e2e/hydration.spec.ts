import { expect, test } from "@playwright/test";

// Hydration only happens on prerendered pages: run this against `vite preview` of a build
// (`PLAYWRIGHT_BASE_URL=http://127.0.0.1:4174/pr-0/ bun run test:e2e -- hydration`); the dev server renders on the client.
const PAGES = [
  "",
  "aiya/",
  "algebra/01_sep03_matrices/",
  "algebra/exam1/#sec:exam1:theory",
  "ejudge/",
] as const;
const HYDRATION = /Hydration failed|hydrat|Minified React error #(?:418|423|425)/iu;

for (const route of PAGES) {
  test(`/${route} hydrates without React errors`, async ({ page }) => {
    const problems: string[] = [];
    page.on("console", (message) => {
      if (message.type() === "error" && HYDRATION.test(message.text())) {
        problems.push(message.text());
      }
    });
    page.on("pageerror", (error) => {
      problems.push(error.message);
    });
    await page.emulateMedia({ colorScheme: "light", reducedMotion: "reduce" });
    await page.goto(route);
    const header = page.locator("[data-site-header]");
    await header.getByRole("button", { name: "Темная тема" }).click();
    await expect(header.getByRole("button", { name: "Светлая тема" })).toBeVisible();
    expect(problems).toEqual([]);
  });
}
