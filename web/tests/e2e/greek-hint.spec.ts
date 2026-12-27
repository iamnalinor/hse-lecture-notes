import { expect, test } from "@playwright/test";

import { mockChat } from "./support/chat.ts";
import { mockSiteData } from "./support/site-data.ts";

test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });

test.beforeEach(async ({ page }) => {
  await mockSiteData(page);
  await page.route("**/data/courses.json", (route) =>
    route.fulfill({
      json: {
        lectures: {
          algebra: [{ date: "2026-09-03", lecture: 1, title: "Корни", week_id: "01_test" }],
        },
        preps: { algebra: [{ id: "kr1", title: "КР-1" }] },
      },
    }),
  );
  await page.route("**/data/algebra/*/fragment.html", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: String.raw`<section id="roots"><h2>Корни</h2>
<p>Один из корней обозначим через <span class="math inline">\xi</span>.</p>
<p><span class="math inline">\alpha + ${"x + ".repeat(80)}1</span></p>
<a href="#roots"><span class="math inline">\beta</span></a></section>`,
    }),
  );
});

for (const [id, kind] of [
  ["01_test", "notes"],
  ["theory", "theory"],
  ["kr1", "prep"],
] as const) {
  test(`a tap names a Greek letter in ${kind} and leaves links, scrolling and selection alone`, async ({
    page,
  }) => {
    const mock = await mockChat(page, { isEmptyThread: true });
    await page.route("**/data/algebra/*/meta.json", (route) =>
      route.fulfill({
        json: {
          date_ru: "",
          kind,
          lecture: 1,
          title: "Корни",
          toc: [{ id: "roots", level: 1, text: "Корни" }],
        },
      }),
    );
    await page.goto(`/algebra/${id}/`);
    const letter = page.locator('#roots span[title="кси"]');
    const tip = page.getByRole("tooltip");
    await expect(letter).not.toHaveAttribute("tabindex");
    await letter.tap();
    await expect(tip).toHaveText("кси");
    await page.locator("#roots").getByRole("heading").tap();
    await expect(tip).toHaveCount(0);
    await page.locator('#roots span[title="альфа"]').tap();
    await expect(tip).toHaveText("альфа");
    const wide = page.locator('#roots .math-inline[tabindex="0"]');
    await wide.evaluate((node) => {
      node.scrollBy(60, 0);
    });
    await expect(tip).toHaveCount(0);
    await page.locator('#roots span[title="бета"]').tap();
    await expect(page).toHaveURL(/#roots$/u);
    await expect(tip).toHaveCount(0);
    await page
      .locator("#roots p")
      .first()
      .evaluate((node) => {
        const range = document.createRange();
        range.selectNodeContents(node);
        const selection = document.getSelection();
        selection?.removeAllRanges();
        selection?.addRange(range);
        document.dispatchEvent(new Event("selectionchange"));
      });
    await page.getByRole("button", { name: "Спросить в чате, процитировав выделенное" }).click();
    await expect(page.locator('.ai-draft-quote span[title="кси"]')).toBeVisible();
    await page.getByRole("button", { name: "Отправить", exact: true }).click();
    await mock.received;
    expect(mock.sent[0]).toMatchObject({ course: "algebra", docId: id });
    mock.complete();
    await page.locator('.ai-user .ai-quote span[title="кси"]').tap();
    await expect(tip).toHaveText("кси");
  });
}

test("Escape dismisses the name in an answer without closing chat", async ({ page }) => {
  const mock = await mockChat(page, { isEmptyThread: true });
  await page.goto("/");
  await page.getByTitle("Чат с ИИ").click();
  const input = page.getByRole("textbox", { name: "Сообщение в чат" });
  await input.fill("Что за буква?");
  await page.getByRole("button", { name: "Отправить", exact: true }).click();
  await mock.received;
  mock.complete(undefined, String.raw`Корень $\xi$.`);
  await page.locator('.ai-answer span[title="кси"]').tap();
  const tip = page.getByRole("tooltip", { name: "кси" });
  await expect(tip).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(tip).toHaveCount(0);
  await expect(input).toBeVisible();
});
