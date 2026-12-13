import { expect, test } from "@playwright/test";

import { mockChat } from "./support/chat.ts";
import { mockSiteData } from "./support/site-data.ts";

const intro = "Да. Напиши менеджеру программы примерно так:";
const excerpt =
  "Здравствуйте! Подскажите, пожалуйста, можно ли узнать, скольким студентам АИЯ в прошлом учебном году выписали служебную записку? Если такая статистика есть, буду благодарен за информацию.";
const outro =
  "Лучше уточнить, какой именно период ты имеешь в виду под «прошлым годом» — например, 2025/26 учебный год или календарный 2025-й.";
const response = `${intro}\n\n> ${excerpt}\n\n${outro}`;

for (const size of ["desktop", "phone"] as const) {
  test.describe(size, () => {
    const isMobile = size === "phone";
    test.use({
      hasTouch: isMobile,
      isMobile,
      viewport: isMobile ? { width: 390, height: 844 } : { width: 1280, height: 800 },
    });

    for (const theme of ["light", "dark"] as const) {
      test(`formats an answer's blockquote in the ${theme} theme`, async ({ page }) => {
        await page.emulateMedia({ colorScheme: theme });
        await mockSiteData(page);
        const mock = await mockChat(page, { isEmptyThread: true });
        await page.goto("/");
        await page.getByTitle("Чат с ИИ").click();
        await page
          .getByRole("textbox", { name: "Сообщение в чат" })
          .fill("Что написать менеджеру?");
        await page.getByRole("button", { name: "Отправить", exact: true }).click();
        await mock.received;
        mock.complete(undefined, response);

        const answer = page.locator(".ai-answer");
        await expect(answer).toContainText(outro);
        const quote = answer.locator("blockquote");
        await expect(quote).toHaveText(excerpt);
        await expect(quote).toHaveCSS("border-left-width", "3px");
        await expect(quote).toHaveCSS(
          "border-left-color",
          theme === "light" ? "rgb(198, 198, 201)" : "rgb(96, 96, 102)",
        );
        await expect(quote).toHaveCSS("padding-left", "12px");
        await expect(quote).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
        await expect(answer.locator(":scope > p")).toHaveText([intro, outro]);

        await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
        await page.getByRole("button", { name: "Скопировать ответ" }).click();
        expect(await page.evaluate(() => globalThis.navigator.clipboard.readText())).toBe(
          `${intro}\n\n${excerpt}\n\n${outro}`,
        );
      });
    }
  });
}

test("renders and quotes formatted text from a streamed Markdown blockquote", async ({ page }) => {
  await mockSiteData(page);
  const mock = await mockChat(page, { isEmptyThread: true });
  await page.goto("/");
  await page.getByTitle("Чат с ИИ").click();
  const input = page.getByRole("textbox", { name: "Сообщение в чат" });
  await input.fill("Вопрос");
  await input.press("Enter");
  await mock.received;

  const start = "В ответе:\n> **Главное**\n> см. [ссылку](https://example.test/) и $x";
  const rest = "$.\n>\n> Ещё один абзац.\nПродолжение.";
  mock.send({ type: "delta", text: start });
  const quote = page.locator(".ai-answer blockquote");
  await expect(quote.locator("strong")).toHaveText("Главное");
  await expect(quote).not.toContainText("$x");
  mock.send({ type: "delta", text: rest });
  await expect(quote.locator(".math-inline")).toBeVisible();
  mock.send({
    type: "done",
    runId: "r",
    status: "done",
    text: start + rest,
    steps: [],
    block: null,
    degraded: { active: false },
    suggestion: null,
  });
  mock.end();

  await expect(quote.locator("p")).toHaveCount(2);
  await expect(quote.getByRole("link", { name: "ссылку" })).toHaveAttribute(
    "href",
    "https://example.test/",
  );
  await expect(page.locator(".ai-answer > p").last()).toHaveText("Продолжение.");
  await expect(page.getByRole("button", { name: "Скопировать ответ" })).toBeVisible();
  await quote.evaluate((element) => {
    const range = document.createRange();
    range.selectNodeContents(element);
    const selection = globalThis.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
  });
  await page.getByRole("button", { name: "Ответить, процитировав выделенное" }).click();
  const draft = page.locator(".ai-draft-quote .ai-quote-txt");
  await expect(draft).toContainText("Главное см. ссылку");
  await expect(draft).toContainText("Ещё один абзац.");
  await expect(draft.locator(".math-inline")).toBeVisible();
});

for (const { example, markup, copied } of [
  { example: "до `x\n> y` после", markup: "code", copied: "до `x\n> y` после" },
  { example: "до $x\n> y$ после", markup: ".math-inline", copied: "до x\n> y после" },
]) {
  test(`keeps comparison operators inside multiline ${markup}`, async ({ page }, testInfo) => {
    await mockSiteData(page);
    const mock = await mockChat(page, { isEmptyThread: true });
    await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
    await page.goto("/");
    await page.getByTitle("Чат с ИИ").click();
    const input = page.getByRole("textbox", { name: "Сообщение в чат" });
    await input.fill("Вопрос");
    await input.press("Enter");
    await mock.received;
    mock.complete(undefined, example);

    const answer = page.locator(".ai-answer");
    await expect(answer.locator(markup)).toContainText(">");
    await expect(answer.locator("blockquote")).toHaveCount(0);
    await page.getByRole("button", { name: "Скопировать ответ" }).click();
    await expect
      .poll(() => page.evaluate(() => globalThis.navigator.clipboard.readText()))
      .toBe(copied);
    await page.screenshot({ path: testInfo.outputPath("inline-comparison.png") });
  });
}
