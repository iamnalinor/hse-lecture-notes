import { expect, test } from "@playwright/test";

import { fitHeading } from "../../scripts/og/render.ts";

test("a cover shortens a title at a word boundary with one ellipsis", async ({ page }) => {
  await page.setContent(
    '<h1 style="font: 54px/1 monospace; width: 373px; overflow-wrap: anywhere">Alpha Beta. Gamma Zeta. Delta Zeta. Alpha Zeta. Epsilon Theta.</h1>',
  );

  await fitHeading(page);

  await expect(page.locator("h1")).toHaveText("Alpha Beta. Gamma Zeta. Delta Zeta. Alpha Zeta…");
});
