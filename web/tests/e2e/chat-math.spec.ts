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

test("long inline formulas in quotes and answers can scroll without moving the message log", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 760 });
  await mockSiteData(page);
  await mockChat(page);
  const tex = String.raw`$\frac{${"x^2 + ".repeat(24)}1}{1}$`;
  await page.route("**/v1/thread?**", (route) => {
    const message = {
      status: "done",
      page: { course: "", docId: "" },
      steps: [],
      runId: null,
      createdAt: 1,
      updatedAt: 1,
      errorMessage: null,
    };
    const thread = {
      id: "t",
      title: "Формулы",
      generatedTitle: null,
      messages: [
        {
          ...message,
          id: "u",
          seq: 1,
          role: "user",
          contentTex: "Почему?",
          quote: { label: "Цитата", tex },
        },
        {
          ...message,
          id: "a",
          seq: 2,
          role: "assistant",
          contentTex: `Тогда ${tex}.`,
          quote: null,
        },
      ],
      createdAt: 1,
      updatedAt: 1,
    };
    return route.fulfill({
      json: { thread, threads: [thread], hasMore: false, requestedThreadMissing: false },
      headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "*" },
    });
  });
  await page.goto("/");
  await page.getByTitle("Чат с ИИ").click();
  for (const selector of [".ai-quote-txt .math-inline", ".ai-answer .math-inline"]) {
    const scroll = await page.locator(selector).evaluate((el) => {
      el.scrollTo({ left: el.scrollWidth, behavior: "instant" });
      return { math: el.scrollLeft, log: el.closest(".ai-scroll")?.scrollLeft };
    });
    expect(scroll.math).toBeGreaterThan(100);
    expect(scroll.log).toBe(0);
  }
});
