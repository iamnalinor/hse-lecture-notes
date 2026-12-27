import { expect, type Locator, test } from "@playwright/test";

import { mockChat } from "./support/chat.ts";
import { mockSiteData } from "./support/site-data.ts";

const dismissCopyAlert = async (button: Locator): Promise<string> => {
  const opening = button.page().waitForEvent("dialog");
  const clicking = button.click();
  const dialog = await opening;
  const message = dialog.message();
  await dialog.accept();
  await clicking;
  expect(dialog.type()).toBe("alert");
  return message;
};

test("alerts when the Clipboard API is unavailable and selects the existing agent URL", async ({
  page,
}) => {
  await mockSiteData(page);
  await mockChat(page, { isEmptyThread: true });
  await page.addInitScript(() => {
    Object.defineProperty(globalThis.navigator, "clipboard", { value: undefined });
  });

  await page.goto("/");
  await page.getByTitle("Чат с ИИ").click();
  const agentLink = page.locator(".ai-agent");
  const url = await agentLink.locator(".ai-agent-url").innerText();
  const message = await dismissCopyAlert(
    agentLink.getByRole("button", { name: "Копировать ссылку" }),
  );
  expect(message).toBe("Не удалось скопировать\nСсылка для агента · Clipboard API unavailable");
  expect(await page.evaluate(() => globalThis.getSelection()?.toString())).toBe(url);
  await expect(agentLink.getByRole("button", { name: "Ссылка скопирована" })).toHaveCount(0);
});

test("alerts without changing the existing code or answer copy payload", async ({ page }) => {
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
  mock.complete(undefined, `**Пример**\n\n\`\`\`js\r\n${code}\r\n\`\`\``);

  for (const [label, selector, text] of [
    ["Скопировать код", ".ai-code", code],
    ["Скопировать ответ", ".ai-foot", `Пример\n\n\`\`\`js\n${code.replaceAll("\r", "")}\n\`\`\``],
  ] as const) {
    const region = page.locator(selector);
    const before = await region.evaluate((element: HTMLElement) => element.offsetHeight);
    const message = await dismissCopyAlert(page.getByRole("button", { name: label }));
    expect(message).toContain("Не удалось скопировать");
    expect(message).toContain("NotAllowedError · Запись отклонена политикой браузера.");
    expect(message).not.toContain("fixture-sid");
    expect(message).not.toContain(code);
    await expect(page.locator("html")).toHaveAttribute("data-copy-fixture", text);
    if (selector === ".ai-code") {
      expect(await page.evaluate(() => globalThis.getSelection()?.toString())).toBe(
        code.replaceAll("\r", ""),
      );
    }
    const after = await region.evaluate((element: HTMLElement) => element.offsetHeight);
    expect(after).toBe(before);
    await expect(region.locator(".is-done")).toHaveCount(0);
  }
  expect(errors).toEqual([]);
});

test("code highlighting resumes when a manual selection collapses", async ({ page }) => {
  await mockSiteData(page);
  const mock = await mockChat(page, { isEmptyThread: true });
  await page.goto("/");
  await page.getByTitle("Чат с ИИ").click();
  const input = page.getByRole("textbox", { name: "Сообщение в чат" });
  await input.fill("Покажи два примера");
  await input.press("Enter");
  await mock.received;
  mock.complete(undefined, "```js\nconst a = 1;\n```\n\n```js\nconst b = 2;\n```");
  const blocks = page.locator(".ai-code code");
  const first = blocks.first();
  await first.evaluate((node) => {
    const text = node.firstChild;
    if (text === null) {
      throw new Error("Missing code text");
    }
    globalThis.getSelection()?.setBaseAndExtent(text, 0, text, text.textContent?.length ?? 0);
  });
  // The second block signals that the highlight debounce has elapsed.
  await expect(blocks.last().locator("[data-syntax]").first()).toBeVisible();
  expect(await page.evaluate(() => globalThis.getSelection()?.toString())).toBe("const a = 1;");
  await expect(first.locator("[data-syntax]")).toHaveCount(0);
  await first.evaluate((node) => globalThis.getSelection()?.collapse(node.firstChild, 1));
  await expect(first.locator("[data-syntax]").first()).toBeVisible();
});
