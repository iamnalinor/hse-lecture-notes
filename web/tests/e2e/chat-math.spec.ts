import { expect, test } from "@playwright/test";

import { mockChat, openSavedChat } from "./support/chat.ts";
import { mockSiteData } from "./support/site-data.ts";

const centerY = (box: null | { readonly y: number; readonly height: number }): number => {
  if (box === null) {
    throw new Error("element has no box");
  }
  return box.y + box.height / 2;
};

test("the slash of ≠ in an answer sits on the equals sign", async ({ page }) => {
  await mockSiteData(page);
  const mock = await mockChat(page, { isEmptyThread: true });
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
          quote: { blockId: "source", label: "Цитата", tex: `Текст цитаты ${tex}` },
        },
        {
          ...message,
          id: "a",
          seq: 2,
          role: "assistant",
          contentTex: `Тогда ${tex}. Короткая формула $x$.`,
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
  await page.locator("[data-page]").evaluate(({ ownerDocument }) => {
    const source = ownerDocument.createElement("p");
    source.id = "source";
    source.textContent = "Блок конспекта";
    ownerDocument.body.append(source);
  });
  await openSavedChat(page, "Формулы");
  const sourceButton = page.getByTitle("Показать в конспекте");
  const quote = page.locator(".ai-quote-txt");
  const quoteFormula = quote.locator(".math-inline");
  const answerFormula = page.locator(".ai-answer .math-inline").first();
  await expect(sourceButton).toBeVisible();
  await expect(sourceButton.locator(".math-inline")).toHaveCount(0);
  await expect(quoteFormula).toHaveAttribute("tabindex", "0");
  await quoteFormula.click({ trial: true });
  await sourceButton.press("Tab");
  await expect(quoteFormula).toBeFocused();
  await expect(answerFormula).toHaveAttribute("tabindex", "0");
  for (const formula of [quoteFormula, answerFormula]) {
    await formula.press("ArrowRight");
    await expect(formula).toBeFocused();
    await expect(formula).toHaveCSS("outline-style", "solid");
    await expect.poll(() => formula.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0);
    expect(await formula.evaluate((el) => el.closest(".ai-scroll")?.scrollLeft)).toBe(0);
  }
  await expect(page.locator(".ai-answer .math-inline").last()).not.toHaveAttribute("tabindex");
  // Click the preview through the source button's overlay, below its label.
  const position = await quote.evaluate((preview) => {
    const button = preview.closest(".ai-quote")?.querySelector(".ai-quote-jump");
    if (button === null || button === undefined) {
      throw new Error("Missing quote jump target");
    }
    const label = button.getBoundingClientRect();
    const text = preview.getBoundingClientRect();
    return { x: text.left - label.left + 5, y: text.top - label.top + 5 };
  });
  await sourceButton.click({ position });
  await expect(page.locator("#source")).toHaveClass("ai-flash-block");
});
