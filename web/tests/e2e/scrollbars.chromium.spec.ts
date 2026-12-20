import { expect, type Page, test } from "@playwright/test";

import { addScrollPanel } from "./support/scroll-panel.ts";
import { mockSiteData } from "./support/site-data.ts";

// Only Chromium can force persistent scrollbar gutters with these flags.
test.use({
  launchOptions: {
    ignoreDefaultArgs: ["--hide-scrollbars"],
    args: ["--disable-gpu", "--disable-features=OverlayScrollbar"],
  },
});

async function gutterPixels(
  page: Page,
  { x, y, height }: { readonly x: number; readonly y: number; readonly height: number },
) {
  const shot = await page.screenshot();
  return await page.locator("body").evaluate(
    async (body, { png, x, y, height }) => {
      const image = body.ownerDocument.createElement("img");
      image.src = `data:image/png;base64,${png}`;
      await image.decode();
      const canvas = body.ownerDocument.createElement("canvas");
      canvas.width = 1;
      canvas.height = height;
      const context = canvas.getContext("2d");
      if (context === null) {
        throw new Error("Cannot sample the scrollbar pixels");
      }
      context.drawImage(image, x, y, 1, height, 0, 0, 1, height);
      return [...context.getImageData(0, 0, 1, height).data];
    },
    { png: shot.toString("base64"), x, y, height },
  );
}

test.describe("classic scrollbars", () => {
  for (const theme of ["light", "dark"] as const) {
    test(`the ${theme} scrollbar appears on wheel and fades without shifting the page or a nested panel`, async ({
      page,
    }) => {
      await page.emulateMedia({ colorScheme: theme });
      await mockSiteData(page);
      await page.goto("/");
      const root = page.locator("html");
      await expect(root).toHaveAttribute("data-scrollbars", "classic");
      await expect(root).toHaveAttribute("data-theme", theme);
      const courses = page.locator("#courses");
      await expect(courses).toBeVisible();
      const pageGeometry = async () =>
        await courses.evaluate((node) => {
          const { x, width } = node.getBoundingClientRect();
          return { x, width, gutter: innerWidth - document.documentElement.clientWidth };
        });
      const initial = await pageGeometry();
      expect(initial.gutter).toBe(8);
      const viewport = page.viewportSize();
      if (viewport === null) {
        throw new Error("Missing viewport");
      }
      const rootSample = { x: viewport.width - 4, y: 80, height: viewport.height - 160 };
      const idlePage = await gutterPixels(page, rootSample);
      await page.mouse.move(400, 400);
      await page.mouse.wheel(0, 230);
      await expect
        .poll(async () => await page.evaluate(() => globalThis.scrollY))
        .toBeGreaterThan(0);
      await expect.poll(async () => await gutterPixels(page, rootSample)).not.toEqual(idlePage);
      expect(await pageGeometry()).toEqual(initial);
      await expect.poll(async () => await gutterPixels(page, rootSample)).toEqual(idlePage);
      expect(await pageGeometry()).toEqual(initial);

      const panel = await addScrollPanel(page);
      const panelSample = { x: 296, y: 100, height: 180 };
      const idlePanel = await gutterPixels(page, panelSample);
      await page.mouse.move(150, 150);
      await page.mouse.wheel(0, 85);
      await expect
        .poll(async () => await panel.evaluate((node) => node.scrollTop))
        .toBeGreaterThan(0);
      await expect.poll(async () => await gutterPixels(page, panelSample)).not.toEqual(idlePanel);
      expect(await panel.evaluate((node) => node.clientWidth)).toBe(192);
      expect(await gutterPixels(page, rootSample)).toEqual(idlePage);
      await expect.poll(async () => await gutterPixels(page, panelSample)).toEqual(idlePanel);
      expect(await panel.evaluate((node) => node.clientWidth)).toBe(192);
    });
  }
});
