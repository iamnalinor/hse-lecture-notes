import { expect, test } from "@playwright/test";

import { mockChat } from "./support/chat.ts";
import { mockSiteData } from "./support/site-data.ts";

const centerY = (box: null | { readonly y: number; readonly height: number }): number => {
  if (box === null) {
    throw new Error("element has no box");
  }
  return box.y + box.height / 2;
};

test("the slash of ≠ in an answer sits on the equals sign", async ({ page }) => {
  await mockSiteData(page);
  const mock = await mockChat(page, true);
  await page.goto("/");
  await page.getByTitle("Чат с ИИ").click();
  const input = page.getByRole("textbox", { name: "Сообщение в чат" });
  await input.fill("Вопрос");
  await input.press("Enter");
  await mock.received;
  mock.complete(undefined, "Тогда $1 \\neq -1$.");
  const answer = page.locator(".ai-answer .katex-html");
  const slash = answer.locator(".rlap > .katex-inner");
  await expect(slash).toHaveCount(1);
  const equals = answer.locator(".mrel:not(:has(*))").filter({ hasText: "=" });
  const offset = centerY(await slash.boundingBox()) - centerY(await equals.boundingBox());
  expect(Math.abs(offset)).toBeLessThan(2);
});
