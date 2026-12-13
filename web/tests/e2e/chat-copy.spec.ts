import { expect, test } from "@playwright/test";

import { mockChat } from "./support/chat.ts";
import { mockSiteData } from "./support/site-data.ts";

test("offers the exact agent URL when the Clipboard API is unavailable", async ({ page }) => {
  await mockSiteData(page);
  await mockChat(page, { isEmptyThread: true });
  await page.addInitScript(() => {
    Object.defineProperty(globalThis.navigator, "clipboard", { value: undefined });
  });

  await page.goto("/");
  await page.getByTitle("Чат с ИИ").click();
  const agentLink = page.locator(".ai-agent");
  const url = await agentLink.locator(".ai-agent-url").innerText();
  await agentLink.getByRole("button", { name: "Копировать ссылку" }).click();

  const status = agentLink.getByRole("status");
  await expect(status).toContainText("Не удалось скопировать");
  await expect(status).toContainText("API буфера обмена недоступен");
  const field = agentLink.getByRole("textbox", { name: "Текст для ручного копирования" });
  expect(await field.textContent()).toBe(url);
  await expect(agentLink.getByRole("button", { name: "Ссылка скопирована" })).toHaveCount(0);
});

test("uses the same text for automatic and manual copy of code and answers", async ({ page }) => {
  await mockSiteData(page);
  const mock = await mockChat(page, { isEmptyThread: true });
  const errors: string[] = [];
  page.on("pageerror", (error) => {
    errors.push(error.message);
  });
  await page.addInitScript(() => {
    Object.defineProperty(globalThis.navigator, "clipboard", {
      value: {
        writeText: (text: string) => {
          document.documentElement.dataset["copyFixture"] = text;
          return Promise.reject(
            new DOMException(
              "Запись отклонена политикой браузера. SID=fixture-sid",
              "NotAllowedError",
            ),
          );
        },
      },
    });
  });
  await page.goto("/");
  await page.getByTitle("Чат с ИИ").click();
  await page.getByRole("textbox", { name: "Сообщение в чат" }).fill("Покажи пример");
  await page.getByRole("button", { name: "Отправить", exact: true }).click();
  await mock.received;
  const code = 'const tag = "<b>";\r\n  log(tag);';
  mock.complete(undefined, `**Пример**\n\n\`\`\`js\n${code}\n\`\`\``);

  for (const [label, selector, text] of [
    ["Скопировать код", ".ai-code", code],
    ["Скопировать ответ", ".ai-foot", `Пример\n\n\`\`\`js\n${code.replaceAll("\r", "")}\n\`\`\``],
  ] as const) {
    await page.getByRole("button", { name: label }).click();
    const region = page.locator(selector);
    const status = region.getByRole("status");
    await expect(status).toContainText("Запись отклонена политикой браузера.");
    await expect(status).not.toContainText("fixture-sid");
    await expect(status).not.toContainText(code);
    const field = region.getByRole("textbox", { name: "Текст для ручного копирования" });
    await expect(field).toHaveAttribute("aria-readonly", "true");
    expect(await field.textContent()).toBe(text);
    await expect(page.locator("html")).toHaveAttribute("data-copy-fixture", text);
    await field.focus();
    const selected = await page.evaluate(() => globalThis.getSelection()?.toString());
    expect(selected).toBe(text);
  }
  expect(errors).toEqual([]);
});
