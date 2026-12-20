import { expect, test } from "@playwright/test";

import { mockSiteData } from "./support/site-data.ts";

for (const width of [390, 1440]) {
  test(`lecture links stay inside their own rows at ${String(width)}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 820 });
    await page.clock.setFixedTime(new Date("2026-12-18T16:54:00Z"));
    await mockSiteData(page);
    await page.route("**/data/courses.json", (route) =>
      route.fulfill({
        json: {
          lectures: {
            discrete: [1, 26].map((lecture) => ({
              date: "2026-09-04",
              lecture,
              title: `Лекция ${String(lecture)}`,
              week_id: `${String(lecture).padStart(2, "0")}_test`,
            })),
          },
          preps: { discrete: [{ id: "kr2", title: "КР-2" }] },
        },
      }),
    );
    for (const path of ["/", "/discrete/"]) {
      await page.goto(path);
      const rows = page.locator("tbody tr").filter({ hasText: "Лекция" });
      await expect(rows).toHaveCount(2);
      // WebKit 240961: a table row did not establish a containing block.
      await page.addStyleTag({ content: "tr { position: static !important }" });
      const overlay = rows.first().locator('a[aria-hidden="true"]:visible').first();
      await overlay.hover();
      await page.mouse.down();
      const isFocused = await overlay.evaluate((node) => node === document.activeElement);
      await page.mouse.move(0, 0);
      await page.mouse.up();
      expect(isFocused).toBe(false);
      const lectureRows = await rows.all();
      for (const row of lectureRows) {
        await row.evaluate((node) => {
          node.scrollIntoView({ block: "center" });
        });
        const link = row.getByRole("link", { name: /Лекция/u });
        const href = await link.getAttribute("href");
        const cells = await row.locator("td:visible:not(:has([download]))").all();
        for (const cell of cells) {
          expect(
            await cell.evaluate((node) => {
              const rect = node.getBoundingClientRect();
              return document
                .elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2)
                ?.closest("a")
                ?.getAttribute("href");
            }),
          ).toBe(href);
        }
      }
    }
    await page.getByRole("link", { name: "КР-2" }).click();
    await expect(page).toHaveURL(/\/discrete\/kr2\/$/u);
  });
}
