import { expect, type Locator, type Page, test } from "@playwright/test";

import { mockChat, openSavedChat, savedAnswer, suggestion, userQuestion } from "./support/chat.ts";
import { mockSiteData } from "./support/site-data.ts";
import { installFakeVisualViewport, setKeyboardHeight } from "./support/visual-viewport.ts";

test.beforeEach(async ({ page }) => {
  await mockSiteData(page);
});

const openChat = async (page: Parameters<typeof mockChat>[0]) => {
  await page.goto("/");
  await expect(page.locator("[data-page]")).toBeVisible();
  await page.getByTitle("Чат с ИИ").click();
  const input = page.getByRole("textbox", { name: "Сообщение в чат" });
  await expect(input).toBeVisible();
  return input;
};

test("a question sent before the entry page loads receives its answer without a retry", async ({
  page,
}) => {
  const mock = await mockChat(page, { isEmptyThread: true, shouldHoldMeta: true });
  const data = Promise.withResolvers<undefined>();
  await page.route("**/data/curriculum.json", async (route) => {
    await data.promise;
    await route.fallback();
  });
  await page.goto("/");
  await page.getByTitle("Чат с ИИ").click();
  const input = page.getByRole("textbox", { name: "Сообщение в чат" });
  await input.fill(userQuestion);
  await input.press("Enter");
  await mock.received;
  await expect(page.locator("[data-page]")).toHaveCount(0);
  data.resolve(undefined);
  await expect(page.locator("[data-page]")).toBeVisible();
  mock.sendMeta();
  const answer = "Ответ после загрузки страницы.";
  mock.complete(undefined, answer);
  await expect(page.getByText(answer)).toBeVisible();
  await expect(page.getByText("Отправка не подтверждена")).toHaveCount(0);
  expect(mock.sent).toHaveLength(1);
});

test("a visit opens a new chat, and the saved conversation stays in history", async ({ page }) => {
  await mockChat(page);
  const input = await openChat(page);
  await expect(input).toHaveAttribute("placeholder", "Задай вопрос");
  await expect(page.locator(".ai-user")).toHaveCount(0);
  await page.getByRole("button", { name: "История чатов" }).click();
  await page
    .getByRole("group", { name: "История чатов" })
    .getByRole("button", { name: "Производная" })
    .click();
  await expect(page.locator(".ai-user")).toHaveCount(1);
  await expect(page.getByText(userQuestion)).toBeVisible();
  await expect(input).toHaveAttribute("placeholder", suggestion);
  // The next visit does not continue the conversation shown before it.
  await page.reload();
  await expect(page.locator("[data-page]")).toBeVisible();
  await page.getByTitle("Чат с ИИ").click();
  await expect(input).toHaveAttribute("placeholder", "Задай вопрос");
  await expect(page.locator(".ai-user")).toHaveCount(0);
  await page.getByRole("button", { name: "История чатов" }).click();
  await expect(
    page.getByRole("group", { name: "История чатов" }).getByRole("button", { name: "Производная" }),
  ).toBeVisible();
});

test("a visit opens the latest chat when its answer is still running", async ({ page }) => {
  await mockChat(page);
  const now = Date.now();
  const runningThread = {
    id: "t",
    title: "Производная",
    generatedTitle: "Производная",
    createdAt: now,
    updatedAt: now,
    messages: [
      {
        id: "u",
        seq: 1,
        role: "user",
        status: "done",
        page: { course: "", docId: "" },
        contentTex: userQuestion,
        quote: null,
        steps: [],
        runId: "r",
        createdAt: now,
        updatedAt: now,
        errorMessage: null,
      },
      {
        id: "a",
        seq: 2,
        role: "assistant",
        status: "running",
        page: { course: "", docId: "" },
        contentTex: "",
        quote: null,
        steps: [],
        runId: "r",
        createdAt: now,
        updatedAt: now,
        errorMessage: null,
        suggestion: null,
      },
    ],
  };
  await page.route("**/v1/thread?**", (route) =>
    route.fulfill({
      status: 200,
      headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "*" },
      json: {
        thread: runningThread,
        threads: [runningThread],
        hasMore: false,
        requestedThreadMissing: false,
      },
    }),
  );
  await page.route("**/v1/runs/**", (route) =>
    route.fulfill({
      status: 200,
      headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "*" },
      json: {
        runId: "r",
        threadId: "t",
        assistantMessageId: "a",
        expiresAt: now + 3_600_000,
        status: "running",
      },
    }),
  );
  await openChat(page);
  await expect(page.locator(".ai-user")).toHaveCount(1);
  await expect(page.getByText(userQuestion)).toBeVisible();
});

test("suggestion fits on mobile and Tab accepts it without sending", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const mock = await mockChat(page);
  await page.goto("/");
  await expect(page.locator("[data-page]")).toBeVisible();
  const input = await openSavedChat(page);
  expect(await input.evaluate((el) => el.scrollHeight <= el.clientHeight)).toBe(true);
  await input.focus();
  await input.press("Tab");
  await expect(input).toHaveValue(suggestion);
  expect(mock.sent).toHaveLength(0);
  await input.fill("");
  await expect(input).not.toHaveAttribute("placeholder", suggestion);
});

test("opens WolframAlpha from the answer in a new tab", async ({ page }) => {
  const mock = await mockChat(page);
  const input = await openChat(page);
  const href = "https://www.wolframalpha.com/input?i=plot%20sin(cos(x))";
  await page.context().route(href, (route) => route.fulfill({ body: "WolframAlpha" }));
  await input.fill("Покажи график sin(cos(x))");
  await input.press("Enter");
  await mock.received;
  mock.complete(undefined, `Вот [график\nвложенной функции](${href}).`);

  const link = page.getByRole("link", { name: "график вложенной функции" });
  const [popup] = await Promise.all([page.waitForEvent("popup"), link.click()]);
  await expect(popup).toHaveURL(href);
  await expect(input).toBeVisible();
  await popup.close();
});

test.describe("touch composer", () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });
  test("the composer rises with the on-screen keyboard and returns when it closes", async ({
    page,
  }) => {
    await installFakeVisualViewport(page);
    await mockChat(page);
    const input = await openChat(page);
    await input.focus();
    await setKeyboardHeight(page, 336);
    await expect
      .poll(async () => (await boxOf(input)).y + (await boxOf(input)).height)
      .toBeLessThan(844 - 336);
    await setKeyboardHeight(page, 0);
    await expect.poll(async () => (await boxOf(input)).y).toBeGreaterThan(844 - 336);
  });

  test("a one-line field with the ghost suggestion is as tall as the send button", async ({
    page,
  }) => {
    await mockChat(page);
    await page.goto("/");
    await expect(page.locator("[data-page]")).toBeVisible();
    const input = await openSavedChat(page);
    await input.evaluate((el) => {
      el.setAttribute("placeholder", "а как его быстро считать");
    });
    await input.fill("а как");
    const field = await input.boundingBox();
    const button = await page.locator(".ai-send").boundingBox();
    expect(field?.height).toBe(button?.height);
    expect(field?.y).toBe(button?.y);
  });

  for (const width of [320, 390, 768]) {
    test.describe(`at ${String(width)} px`, () => {
      // Firefox hangs when a touch page is resized, so the page opens at this width.
      test.use({ viewport: { width, height: 844 } });
      test("caption buttons keep separate touch areas", async ({ page }) => {
        await mockChat(page, { isContextLimited: true });
        await page.goto("/");
        await openSavedChat(page);
        for (const name of ["создать новый чат", "Сменить аккаунт"]) {
          const button = page.getByRole("button", { name });
          await expect(button).toBeVisible();
          // Walk from the center in both directions while a tap still lands on this button.
          const area = await button.evaluate((element) => {
            const box = element.getBoundingClientRect();
            const x = box.x + box.width / 2;
            const y = box.y + box.height / 2;
            const reach = (step: number) => {
              let distance = 0;
              while (document.elementFromPoint(x, y + step * (distance + 1)) === element) {
                distance += 1;
              }
              return distance;
            };
            return {
              height: reach(-1) + reach(1) + 1,
              minimum: matchMedia("(any-pointer: coarse)").matches ? 44 : 28,
            };
          });
          expect(area.height, name).toBeGreaterThanOrEqual(area.minimum);
        }
        // The areas above must not reach into the composer controls either.
        const send = page.getByRole("button", { name: "Отправить" });
        const isSendOnTop = await send.evaluate((element) => {
          const box = element.getBoundingClientRect();
          const hit = document.elementFromPoint(box.x + box.width / 2, box.bottom - 2);
          return element.contains(hit);
        });
        expect(isSendOnTop).toBe(true);
      });
    });
  }
  test("Enter on the on-screen keyboard starts a new line; the button sends", async ({ page }) => {
    const mock = await mockChat(page, { isEmptyThread: true });
    const input = await openChat(page);
    await input.fill("первая строка");
    await input.press("Enter");
    await input.pressSequentially("вторая");
    await expect(input).toHaveValue("первая строка\nвторая");
    expect(mock.sent).toHaveLength(0);
    await page.getByRole("button", { name: "Отправить" }).click();
    await mock.received;
    expect(mock.sent).toHaveLength(1);
  });
});

test("with the chat open on desktop the header keeps the courses and history is a narrow dropdown", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await mockChat(page);
  await openChat(page);
  await expect(page.getByRole("navigation", { name: "Разделы" })).toBeVisible();
  const row = page.locator("[data-top-bar-row]");
  expect(await row.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  const trigger = page.getByRole("button", { name: "История чатов" });
  await trigger.click();
  const menu = await boxOf(page.getByRole("group", { name: "История чатов" }));
  const button = await boxOf(trigger);
  expect(menu.width).toBeLessThanOrEqual(360);
  expect(menu.x + menu.width).toBeGreaterThan(button.x);
  expect(menu.y).toBeGreaterThan(button.y + button.height);
});

test("history closes outside and with Escape while chat stays open", async ({ page }) => {
  await mockChat(page);
  const input = await openChat(page);
  const trigger = page.getByRole("button", { name: "История чатов" });
  const menu = page.getByRole("group", { name: "История чатов" });
  await trigger.click();
  await expect(menu).toBeVisible();
  await input.click();
  await expect(menu).toBeHidden();
  await trigger.click();
  await page.keyboard.press("Escape");
  await expect(menu).toBeHidden();
  await expect(trigger).toBeFocused();
  await expect(input).toBeVisible();
});

test("topic arrives before the answer and one submitted question stays in history", async ({
  page,
}) => {
  const mock = await mockChat(page, { isEmptyThread: true });
  const input = await openChat(page);
  await input.fill("Объясни правило");
  await input.press("Enter");
  await expect(page.locator(".ai-title")).toHaveText("Новая тема");
  await expect(page.getByText("Готовый ответ на вопрос.")).toHaveCount(0);
  mock.complete();
  await expect(page.getByText("Готовый ответ на вопрос.")).toBeVisible();
  await expect(page.locator(".ai-user")).toHaveCount(1);
  await expect(input).toHaveValue("");
  await expect(input).toHaveAttribute("placeholder", suggestion);
  expect(mock.sent).toHaveLength(1);
});

test("the header says «Чат» until the topic arrives and never shows the question", async ({
  page,
}) => {
  const mock = await mockChat(page, { isEmptyThread: true });
  mock.holdTitle();
  const input = await openChat(page);
  await input.fill("Объясни правило");
  await input.press("Enter");
  await mock.received;
  await expect(page.locator(".ai-user")).toHaveText(/Объясни правило/u);
  await expect(page.locator(".ai-title")).toHaveText("Чат");
  await page.getByRole("button", { name: "История чатов" }).click();
  await expect(page.getByRole("group", { name: "История чатов" })).toHaveText("Чат");
  await page.keyboard.press("Escape");
  mock.sendTitle();
  await expect(page.locator(".ai-title")).toHaveText("Новая тема");
  mock.complete();
  await expect(page.locator(".ai-title")).toHaveText("Новая тема");
});

test("an early stop waits for meta while the answer stream remains readable", async ({ page }) => {
  const mock = await mockChat(page, { isEmptyThread: true, shouldHoldMeta: true });
  const stopped = Promise.withResolvers<Record<string, string>>();
  await page.route("**/v1/runs/r/stop", async (route) => {
    stopped.resolve(await route.request().allHeaders());
    await route.fulfill({ status: 204, headers: { "Access-Control-Allow-Origin": "*" } });
  });
  const input = await openChat(page);
  await input.fill("Объясни правило");
  await input.press("Enter");
  await mock.received;
  expect(mock.sent).toHaveLength(1);
  await page.getByRole("button", { name: "Остановить ответ" }).click();
  mock.sendMeta();
  const headers = await stopped.promise;
  expect(headers["x-browser-token"]).toBe("browser-e2e");
  expect(headers["x-session-token"]).toBe("session-e2e");
  const text = "Первые слова ответа";
  mock.send({ type: "delta", text });
  await expect(page.getByText(text, { exact: true })).toBeVisible();
  await expect(page.getByText("Ответ остановлен")).toHaveCount(0);
  mock.send({
    type: "done",
    runId: "r",
    status: "stopped",
    text,
    steps: [],
    block: null,
    degraded: { active: false },
  });
  mock.end();
  await expect(page.getByText("Ответ остановлен")).toBeVisible();
  await expect(page.getByRole("button", { name: "Повторить", exact: true })).toBeEnabled();
});

test("a refused stop leaves the answer streaming and allows a second click", async ({
  page,
}, info) => {
  const mock = await mockChat(page, { isEmptyThread: true });
  let stopCount = 0;
  await page.route("**/v1/runs/r/stop", async (route) => {
    stopCount += 1;
    await route.fulfill({
      status: stopCount < 3 ? 503 : 204,
      headers: { "Access-Control-Allow-Origin": "*" },
    });
  });
  const input = await openChat(page);
  await input.fill("Как найти корни квадратного уравнения?");
  await input.press("Enter");
  await expect(page.locator(".ai-title")).toHaveText("Новая тема");
  const initial = "Сначала вычислим дискриминант.";
  mock.send({ type: "delta", text: initial });
  await expect(page.getByText(initial)).toBeVisible();
  const stop = page.getByRole("button", { name: "Остановить ответ" });
  await stop.click();
  const warning = page.getByRole("status").filter({ hasText: "Не удалось остановить ответ" });
  await expect(warning).toBeVisible();
  expect(stopCount).toBe(2);
  const more = " Если он положителен, у уравнения два действительных корня.";
  mock.send({ type: "delta", text: more });
  await expect(page.getByText(initial + more, { exact: true })).toBeVisible();
  await expect(stop).toBeEnabled();
  await page.locator("#ai-panel").screenshot({ path: info.outputPath("stop-refused.png") });
  await stop.click();
  await expect(warning).toBeHidden();
  expect(stopCount).toBe(3);
  mock.send({
    type: "done",
    runId: "r",
    status: "stopped",
    text: initial + more,
    steps: [],
    block: null,
    degraded: { active: false },
  });
  mock.end();
  await expect(page.getByText("Ответ остановлен")).toBeVisible();
});

test("retry after a gateway error before meta reuses the original request ID", async ({ page }) => {
  const mock = await mockChat(page, { isEmptyThread: true });
  let unconfirmedId: unknown;
  await page.route(
    "**/v1/messages",
    async (route) => {
      const payload = route.request().postDataJSON() as Record<string, unknown>;
      unconfirmedId = payload["clientRequestId"];
      await route.fulfill({
        status: 502,
        contentType: "text/html",
        headers: { "Access-Control-Allow-Origin": "*" },
        body: "<h1>Bad gateway</h1>",
      });
    },
    { times: 1 },
  );
  const input = await openChat(page);
  await input.fill("Объясни правило.");
  await input.press("Enter");
  await expect(
    page.getByText("Соединение прервано до подтверждения. Можно повторить запрос."),
  ).toBeVisible();
  await page.getByRole("button", { name: "Повторить", exact: true }).click();
  await mock.received;
  expect(typeof unconfirmedId).toBe("string");
  expect(mock.sent[0]?.["clientRequestId"]).toBe(unconfirmedId);
  mock.complete();
  await expect(page.getByText("Готовый ответ на вопрос.")).toBeVisible();
  await expect(page.locator(".ai-user")).toHaveCount(1);
});

test("server errors show their reason instead of an invented timeout", async ({ page }) => {
  const mock = await mockChat(page, { isEmptyThread: true });
  const input = await openChat(page);
  await input.fill("Вопрос");
  await input.press("Enter");
  await expect(page.locator(".ai-title")).toHaveText("Новая тема");
  const reason = "Внутренняя ошибка сервера. Попробуй еще раз. Код: internal_error.";
  mock.complete(reason);
  await expect(page.getByText(reason)).toBeVisible();
  await expect(page.getByRole("button", { name: "Повторить", exact: true })).toBeEnabled();
  await expect(page.getByText("Сервер не ответил вовремя.", { exact: false })).toHaveCount(0);
});

test("an incompatible first frame shows a readable error and keeps the chat usable", async ({
  page,
}) => {
  await mockChat(page, { isEmptyThread: true });
  await page.route("**/v1/messages", (route) =>
    route.fulfill({
      contentType: "application/x-ndjson",
      headers: { "Access-Control-Allow-Origin": "*" },
      body: `${JSON.stringify({
        type: "meta",
        threadId: "t",
        runId: "r",
        assistantMessageId: "a",
        userMessageId: "u",
        threadTitle: "Вопрос",
      })}\n`,
    }),
  );
  const input = await openChat(page);
  await input.fill("Почему?");
  await input.press("Enter");
  await expect(
    page.getByText("Не удалось прочитать ответ сервера. Попробуй еще раз."),
  ).toBeVisible();
  await expect(input).toBeEditable();
});

test("mobile header keeps Chat text and collapses search first", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await expect(page.getByPlaceholder("Поиск", { exact: true })).toBeVisible();
  await expect(page.getByTitle("Чат с ИИ")).toContainText("Чат");
  await page.setViewportSize({ width: 320, height: 844 });
  // folded, the field is `sr-only` (still focusable for the keyboard on a tap): a 1 px clip box
  expect(
    (await page.getByPlaceholder("Поиск", { exact: true }).evaluate((field) => {
      const box = field.closest("label")?.parentElement?.getBoundingClientRect();
      return box === undefined ? -1 : box.width;
    })) <= 1,
  ).toBe(true);
  await expect(page.getByRole("button", { name: "Поиск", exact: true })).toBeVisible();
  await expect(page.getByTitle("Чат с ИИ")).toContainText("Чат");
  expect(
    await page.evaluate(
      () => globalThis.document.documentElement.scrollWidth <= globalThis.innerWidth,
    ),
  ).toBe(true);
});

test("one early click opens chat when the route and chat finish loading separately", async ({
  page,
}) => {
  const routeReady = Promise.withResolvers<boolean>();
  const chatReady = Promise.withResolvers<boolean>();
  await page.route("**/features/home/page.tsx*", async (route) => {
    await routeReady.promise;
    await route.continue();
  });
  await page.route("**/shared/chat/runtime.tsx*", async (route) => {
    await chatReady.promise;
    await route.continue();
  });
  await page.goto("/", { waitUntil: "commit" });
  const button = page.getByTitle("Чат с ИИ");
  await button.click();
  try {
    routeReady.resolve(true);
    await expect(page.locator("[data-page]")).toBeVisible();
    await expect(button).toHaveAttribute("aria-expanded", "true");
  } finally {
    routeReady.resolve(true);
    chatReady.resolve(true);
  }
  await expect(page.getByRole("textbox", { name: "Сообщение в чат" })).toBeVisible();
});

test("the chat opens while the entry page's data is still loading", async ({ page }) => {
  const dataReady = Promise.withResolvers<boolean>();
  await page.route("**/curriculum.json*", async (route) => {
    await dataReady.promise;
    await route.continue();
  });
  await page.goto("/", { waitUntil: "commit" });
  try {
    // Past `MAX_WAIT_MS` the shell with its skeleton is up and the page is not.
    await expect(page.getByRole("status", { name: "Загрузка" })).toBeVisible();
    await page.getByTitle("Чат с ИИ").click();
    await expect(page.getByRole("textbox", { name: "Сообщение в чат" })).toBeVisible();
  } finally {
    dataReady.resolve(true);
  }
  await expect(page.locator("[data-page]")).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Сообщение в чат" })).toBeVisible();
});

test("mobile chat keeps keyboard focus inside and returns it to the header", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockChat(page, { isEmptyThread: true });
  const input = await openChat(page);
  await input.focus();
  for (let i = 0; i < 15; i++) {
    await page.keyboard.press("Tab");
    await expect(page.locator("#ai-panel :focus")).toHaveCount(1);
  }
  await page.keyboard.press("Escape");
  await expect(page.getByTitle("Чат с ИИ")).toBeFocused();
});

const mockTwoLectures = async (page: Page) => {
  const mock = await mockChat(page, { isEmptyThread: true });
  const lectures = [1, 2].map((n) => ({
    date: "2026-09-03",
    lecture: n,
    title: `Тестовая лекция ${n}`,
    week_id: `0${n}_test`,
  }));
  await page.route("**/data/courses.json", (route) =>
    route.fulfill({ json: { lectures: { algebra: lectures } } }),
  );
  await page.route("**/data/algebra/*/meta.json", (route) =>
    route.fulfill({
      json: {
        date_ru: "3 сентября",
        lecture: 1,
        title: "Тестовая лекция",
        kind: "notes",
        toc: [{ id: "section", level: 1, text: "Раздел" }],
      },
    }),
  );
  await page.route("**/data/algebra/*/fragment.html", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: '<section id="section"><h2>Раздел</h2><p style="text-align:right">Правый край</p><a href="#section">Следующая ссылка</a></section>',
    }),
  );
  return mock;
};

test("a citation opens the other lecture on mobile and contents stay reachable on a laptop", async ({
  page,
}) => {
  const mock = await mockTwoLectures(page);
  await page.setViewportSize({ width: 320, height: 780 });
  await page.goto("/algebra/01_test");
  await expect(page.locator("[data-page] h1")).toBeVisible();
  const edge = page.locator("#section p");
  await edge.scrollIntoViewIfNeeded();
  await edge.evaluate((element) => {
    const range = document.createRange();
    range.selectNodeContents(element);
    globalThis.getSelection()?.addRange(range);
    document.dispatchEvent(new Event("selectionchange"));
  });
  const quote = page.getByRole("button", { name: "Спросить в чате, процитировав выделенное" });
  await expect(quote).toBeVisible();
  const bounds = await quote.boundingBox();
  expect(bounds).not.toBeNull();
  expect(Math.round((bounds?.x ?? 0) + (bounds?.width ?? 0))).toBeLessThanOrEqual(312);
  await quote.click();
  const composer = page.getByRole("textbox", { name: "Сообщение в чат" });
  await expect(composer).toBeFocused();
  await composer.fill("Черновик вопроса");
  const hasQuoteHighlight = () => page.evaluate<boolean>('CSS.highlights.has("ai-quote")');
  await expect.poll(hasQuoteHighlight).toBe(true);
  await page.keyboard.press("Escape");
  await expect(edge).toBeFocused();
  await expect.poll(hasQuoteHighlight).toBe(false);
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: "Следующая ссылка" })).toBeFocused();

  await page.getByTitle("Чат с ИИ").click();
  await expect(composer).toHaveValue("Черновик вопроса");
  await expect(page.locator(".ai-draft-quote")).toContainText("Правый край");
  for (const width of [1280, 1440]) {
    await page.setViewportSize({ width, height: 844 });
    await expect(page.locator("[data-toc-pill] button")).toBeVisible();
    await page.locator("[data-toc-pill] button").click();
    await expect(page.getByRole("dialog", { name: "Оглавление" })).toBeVisible();
    await page.keyboard.press("Escape");
  }
  await page.setViewportSize({ width: 390, height: 844 });
  const input = page.getByRole("textbox", { name: "Сообщение в чат" });
  await input.fill("Следующая лекция");
  await input.press("Enter");
  await expect(page.locator(".ai-title")).toHaveText("Новая тема");
  mock.complete(
    undefined,
    `[Открыть раздел](/algebra/02_test#section)

${"Остальная часть ответа.\n\n".repeat(40)}`,
  );
  const followUp = "Уточнение к первой лекции";
  await input.fill(followUp);
  await page.getByRole("link", { name: "Открыть раздел" }).click();
  await expect(page).toHaveURL(/02_test#section$/u);
  await expect(page.getByTitle("Чат с ИИ")).toHaveAttribute("aria-expanded", "false");
  await page.getByTitle("Чат с ИИ").click();
  await expect(input).toBeVisible();
  await expect(page.locator(".ai-title")).toHaveText("Новая тема");
  await expect(page.getByRole("link", { name: "Открыть раздел" })).toBeInViewport();
  await expect(input).toHaveValue(followUp);
  await input.press("Enter");
  await expect
    .poll(() => mock.sent.at(-1))
    .toMatchObject({
      docId: "01_test",
      threadId: "t",
      text: followUp,
    });
});

test("a question without a cached allowance passes browser verification and states the session", async ({
  page,
}) => {
  const mock = await mockChat(page, { hasAllowance: false });
  // A Turnstile that passes by itself, so that the question has to ask for an allowance.
  await page.route("https://challenges.cloudflare.com/**", (route) =>
    route.fulfill({
      contentType: "application/javascript",
      body: "window.turnstile={ready:f=>f(),render:(host,opts)=>{setTimeout(()=>opts.callback('e2e-token'),0);return 'e2e';},reset:(id)=>{},remove:()=>{}};",
    }),
  );
  const input = await openChat(page);
  const allowanceCalls: string[] = [];
  page.on("request", (request) => {
    if (request.method() === "POST" && new URL(request.url()).pathname === "/v1/allowance") {
      allowanceCalls.push(request.url());
    }
  });
  await input.fill("Объясни правило");
  await input.press("Enter");
  // The allowance request goes out with credentials, for the relay's cookie: its CORS answer has to
  // name the origin, or the question never leaves. The question then states the stored session.
  await mock.received;
  expect(allowanceCalls).toHaveLength(1);
  expect(mock.sent[0]).toMatchObject({ sessionToken: "session-e2e", text: "Объясни правило" });
  // The browser kept the relay's cookie from the credentialed answer: with `credentials: "omit"`
  // it would have dropped it. It is first-party, opaque to scripts and scoped to the relay path.
  expect(await mock.relayCookies()).toMatchObject([
    {
      domain: "127.0.0.1",
      httpOnly: true,
      name: "hse_allowance",
      path: "/v1/ejudge/ws",
      sameSite: "Lax",
      secure: false,
      value: "allowance-e2e",
    },
  ]);
  expect(await page.context().cookies("http://127.0.0.1:8787/v1/messages")).toEqual([]);
  // `HttpOnly`: no page script ever sees it.
  expect(await page.evaluate(() => globalThis.document.cookie)).not.toContain("hse_allowance");
  mock.complete();
  await expect(page.getByText("Готовый ответ на вопрос.")).toBeVisible();
});

/** A Turnstile that passes by itself and counts its renders, so a repeated check can be told apart. */
const passingTurnstile = async (page: Page): Promise<void> => {
  await page.route("https://challenges.cloudflare.com/**", (route) =>
    route.fulfill({
      contentType: "application/javascript",
      body: "window.turnstile={ready:f=>f(),render:(host,opts)=>{window.__renders=(window.__renders||0)+1;setTimeout(()=>opts.callback('e2e-token'),0);return 'e2e';},reset:()=>{},remove:()=>{}};",
    }),
  );
};
const turnstileRenders = (page: Page): Promise<number> =>
  page.evaluate(() => {
    const counters = globalThis as unknown as { __renders?: number };
    return counters.__renders ?? 0;
  });

test("a fresh allowance still shows the chat admission refusal and its countdown", async ({
  page,
}) => {
  await mockChat(page, { isEmptyThread: true, visitor: "guest" });
  await passingTurnstile(page);
  await page.route("http://127.0.0.1:8787/v1/messages", async (route) => {
    const request = route.request();
    if (request.method() === "OPTIONS") {
      await route.fallback();
      return;
    }
    await route.fulfill({
      status: 429,
      headers: {
        "access-control-allow-origin": String(request.headers()["origin"]),
        "access-control-expose-headers": "Retry-After",
        "retry-after": "45",
      },
      json: {
        type: "error",
        code: "rate_limited",
        message: "Запрос отклонен по ограничениям чата.",
        block: { code: "rate_limited", retryAfterSec: 45 },
        retryAfterSec: 45,
      },
    });
  });
  const input = await openChat(page);
  await input.fill("Объясни правило");
  await input.press("Enter");
  await expect(page.getByText(/Слишком много вопросов подряд/u)).toContainText(/0:4[0-5]/u);
  await input.fill("Снова");
  await expect(page.getByRole("button", { name: "Отправить" })).toBeDisabled();
  expect(await turnstileRenders(page)).toBe(1);
});

/** What the chat shows for a rate-limited browser check: the server's reason and the wait. */
const RATE_LIMIT_TEXT = /Слишком много запросов с этого адреса за минуту\. Повтори через \d+ с\./u;

/**
The Worker's 429 for a rate-limited browser check, counted. `Retry-After` is not CORS-safelisted:
the page reads it only when the answer exposes it.
*/
const refuseBrowserCheck = async (page: Page, isExposed: boolean): Promise<{ checks: number }> => {
  const counter = { checks: 0 };
  await page.route("http://127.0.0.1:8787/v1/allowance", async (route) => {
    const request = route.request();
    if (request.method() === "OPTIONS") {
      await route.fallback();
      return;
    }
    counter.checks++;
    await route.fulfill({
      status: 429,
      headers: {
        "access-control-allow-credentials": "true",
        "access-control-allow-origin": String(request.headers()["origin"]),
        "retry-after": "60",
        ...(isExposed && { "access-control-expose-headers": "retry-after" }),
      },
      json: {
        code: "rate_limited",
        message: "Слишком много запросов с этого адреса за минуту.",
        retryAfterSec: 60,
      },
    });
  });
  return counter;
};

/** What a script of the page reads off the refusal: the browser applies CORS to `Retry-After`. */
const retryAfterAsReadByPage = (page: Page): Promise<null | string> =>
  page.evaluate(async () => {
    const response = await globalThis.fetch("http://127.0.0.1:8787/v1/allowance", {
      credentials: "include",
      method: "POST",
    });
    return response.headers.get("Retry-After");
  });

for (const [isExposed, readable] of [
  [true, "60"],
  [false, null],
] as const) {
  test(`a rate-limited browser check names the wait with Retry-After ${isExposed ? "exposed" : "not exposed"}, and Turnstile does not run again before it ends`, async ({
    page,
  }) => {
    const mock = await mockChat(page, { hasAllowance: false });
    await passingTurnstile(page);
    const counter = await refuseBrowserCheck(page, isExposed);
    const input = await openChat(page);
    // The browser fact behind the body fallback: an unexposed `Retry-After` is invisible to the page.
    expect(await retryAfterAsReadByPage(page)).toBe(readable);
    const probes = counter.checks;
    await input.fill("Объясни правило");
    await input.press("Enter");
    await expect(page.getByText(RATE_LIMIT_TEXT)).toBeVisible();
    expect(counter.checks).toBe(probes + 1);
    const renders = await turnstileRenders(page);
    // Until the wait is over, another attempt would only run Turnstile to be refused again.
    await input.fill("Еще вопрос");
    await input.press("Enter");
    // The first question gives way to the second but stays in the chat, ready to be repeated.
    const first = page.locator(".ai-user").filter({ hasText: "Объясни правило" });
    await expect(first.getByRole("button", { name: "Повторить" })).toBeVisible();
    await expect(page.locator(".ai-user").filter({ hasText: "Еще вопрос" })).toBeVisible();
    await expect(page.getByText(RATE_LIMIT_TEXT)).toHaveCount(1);
    expect(counter.checks).toBe(probes + 1);
    expect(await turnstileRenders(page)).toBe(renders);
    expect(mock.sent).toHaveLength(0);
  });
}

test("a second tab honors the browser check wait after the first tab closes", async ({ page }) => {
  await mockChat(page, { hasAllowance: false });
  await passingTurnstile(page);
  const first = await refuseBrowserCheck(page, true);
  const input = await openChat(page);
  await input.fill("Первый вопрос");
  await input.press("Enter");
  await expect(page.getByText(RATE_LIMIT_TEXT)).toBeVisible();
  expect(first.checks).toBe(1);

  const second = await page.context().newPage();
  await mockSiteData(second);
  await mockChat(second, { hasAllowance: false });
  await passingTurnstile(second);
  const retry = await refuseBrowserCheck(second, true);
  await page.close();
  const secondInput = await openChat(second);
  await secondInput.fill("Второй вопрос");
  await secondInput.press("Enter");
  await expect(second.getByText(RATE_LIMIT_TEXT)).toBeVisible();
  expect(retry.checks).toBe(0);
  expect(await turnstileRenders(second)).toBe(0);
});

const telegramScript = "https://oauth.telegram.org/js/telegram-login.js*";
const guestLogin = (page: Page) => page.getByRole("button", { name: "Войти", exact: true });
const loginStatus = (page: Page) => page.locator('.ai-bottom [role="status"][aria-atomic="true"]');
const codeDialog = (page: Page) => page.getByRole("dialog", { name: "Вход через Telegram" });

const mockCodeBot = async (page: Page, isAvailable = true) => {
  await page.route("http://127.0.0.1:8787/v1/auth/telegram-code", async (route) => {
    const request = route.request();
    if (request.method() !== "GET") {
      await route.fallback();
      return;
    }
    await route.fulfill({
      status: isAvailable ? 200 : 503,
      headers: { "access-control-allow-origin": String(request.headers()["origin"]) },
      json: isAvailable
        ? { botUsername: "hse_notes_bot" }
        : { code: "telegram_code_unavailable", message: "Вход по коду сейчас недоступен." },
    });
  });
};

const mockGuestChat = async (page: Page) => {
  const mock = await mockChat(page, { isEmptyThread: true, visitor: "guest" });
  await passingTurnstile(page);
  return mock;
};

const delayTelegram = async (page: Page) => {
  const sdk = Promise.withResolvers<undefined>();
  await page.route(telegramScript, async (route) => {
    await sdk.promise;
    await route.fallback();
  });
  return () => {
    sdk.resolve(undefined);
  };
};

const mockTelegramExchange = async (
  page: Page,
  script = "window.Telegram={Login:{auth:(_options,callback)=>callback({id_token:'telegram-e2e'})}};",
) => {
  const browserTokens: (string | undefined)[] = [];
  await page.route(telegramScript, (route) =>
    route.fulfill({
      contentType: "application/javascript",
      body: script,
    }),
  );
  await page.route("http://127.0.0.1:8787/v1/auth/telegram", async (route) => {
    const request = route.request();
    if (request.method() === "OPTIONS") {
      await route.fallback();
      return;
    }
    browserTokens.push(request.headers()["x-browser-token"]);
    await route.fulfill({
      headers: { "access-control-allow-origin": String(request.headers()["origin"]) },
      json: {
        browserToken: "browser-e2e",
        sessionToken: "session-new",
        tier: "default",
        user: { id: 1, name: "Albert" },
      },
    });
  });
  return browserTokens;
};

for (const failure of ["aborted", "hanging"]) {
  test(`guest chat stays usable when the Telegram script is ${failure}`, async ({ page }) => {
    // A first-time guest reads history once the first answer finishes. Return the same turn there.
    const mock = await mockChat(page, { visitor: "guest" });
    await passingTurnstile(page);
    const requested = page.waitForRequest(telegramScript);
    await page.route(telegramScript, async (route) => {
      if (failure === "aborted") {
        await route.abort();
      }
    });
    const input = await openChat(page);
    await requested;
    const login = guestLogin(page);
    await expect(login).toBeEnabled();
    await expect(login).toHaveAttribute("aria-busy", "false");
    await expect(login.locator(".ai-spin")).toHaveCount(0);
    await expect(loginStatus(page)).toBeEmpty();

    await input.fill(userQuestion);
    await input.press("Enter");
    await mock.received;
    expect(mock.sent[0]).toMatchObject({ sessionToken: null, text: userQuestion });
    await expect(page.locator(".ai-title")).toHaveText("Новая тема");
    mock.complete(undefined, savedAnswer);
    await expect(page.getByText(savedAnswer)).toBeVisible();
    await expect(login).toBeEnabled();
    await expect(loginStatus(page)).toBeEmpty();
  });
}

test("the guest limit offers a code login when the Telegram script fails", async ({ page }) => {
  const mock = await mockChat(page, {
    isEmptyThread: true,
    shouldHoldMeta: true,
    visitor: "guest",
  });
  await passingTurnstile(page);
  await mockCodeBot(page);
  let requests = 0;
  await page.route(telegramScript, async (route) => {
    requests++;
    await route.abort();
  });
  const input = await openChat(page);
  await input.fill(userQuestion);
  await input.press("Enter");
  await mock.received;
  mock.send({
    type: "error",
    code: "guest_budget_exceeded",
    message: "Гостевой лимит исчерпан.",
    block: { code: "guest_budget_exceeded" },
  });
  mock.end();
  const login = page.getByRole("button", { name: "Войти через Telegram" });
  await expect(login).toBeEnabled();
  expect(requests).toBe(1);
  await login.click();
  await expect(codeDialog(page)).toBeVisible();
  await expect(loginStatus(page)).toBeEmpty();
  expect(requests).toBe(1);
  await page.keyboard.press("Escape");
  await expect(codeDialog(page)).toBeHidden();
  await expect(login).toBeEnabled();
  await expect(login).toBeFocused();
});

test("a failed Telegram account switch clears its error on send and keeps the account", async ({
  page,
}) => {
  const mock = await mockChat(page, { isEmptyThread: true });
  await mockCodeBot(page, false);
  await page.route(telegramScript, (route) => route.abort());
  const release = await delayTelegram(page);
  const input = await openChat(page);
  const change = page.getByRole("button", { name: "Сменить аккаунт" });
  await expect(change).toBeEnabled();
  await change.click();
  await expect(change).toBeDisabled();
  await expect(change).toHaveAttribute("aria-busy", "true");
  release();
  const error = page.getByText(/^Не удалось открыть вход по коду/u);
  await expect(error).toBeVisible();
  await expect(change).toBeEnabled();
  await input.fill(userQuestion);
  await input.press("Enter");
  await mock.received;
  await expect(error).toBeHidden();
  expect(mock.sent[0]).toMatchObject({ sessionToken: "session-e2e", text: userQuestion });
  mock.complete();
});

test("a hanging Telegram script gives way to a code three seconds after the chat opens and loads again on reopening", async ({
  page,
}) => {
  await page.clock.install();
  await mockGuestChat(page);
  await mockCodeBot(page);
  const exchanges = await mockTelegramExchange(page);
  // Keep the first request in flight even when the application removes the script element.
  await page.route(telegramScript, () => undefined, { times: 1 });
  const preload = page.waitForRequest(telegramScript);
  await openChat(page);
  await preload;
  const login = guestLogin(page);
  await login.click();
  await expect(login).toBeDisabled();
  await page.clock.fastForward(3000);
  await expect(codeDialog(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(codeDialog(page)).toBeHidden();
  await login.click();
  await expect(codeDialog(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(codeDialog(page)).toBeHidden();

  await page.getByRole("button", { name: "Закрыть чат" }).click();
  const requestedAgain = page.waitForResponse(telegramScript);
  await page.getByTitle("Чат с ИИ").click();
  await requestedAgain;
  await guestLogin(page).click();
  await expect(page.getByText(/Ты вошел как Albert/u)).toBeVisible();
  expect(exchanges).toEqual(["browser-e2e"]);
});

test("a first Telegram login keeps one browser check and sends the first question as the account", async ({
  page,
}) => {
  const mock = await mockGuestChat(page);
  const browserTokens = await mockTelegramExchange(page);
  const input = await openChat(page);
  await guestLogin(page).click();
  await expect(page.getByText(/Ты вошел как Albert/u)).toBeVisible();
  await input.fill("Объясни правило");
  await input.press("Enter");
  await mock.received;
  expect(mock.sent[0]).toMatchObject({ sessionToken: "session-new", text: "Объясни правило" });
  expect(browserTokens).toEqual(["browser-e2e"]);
  expect(await turnstileRenders(page)).toBe(1);
  mock.complete();
  await expect(page.getByText("Готовый ответ на вопрос.")).toBeVisible();
});

for (const hasBrowser of [false, true]) {
  test(`Telegram login shows the browser check refusal ${hasBrowser ? "after" : "before"} authentication`, async ({
    page,
  }) => {
    await mockGuestChat(page);
    const browserTokens = await mockTelegramExchange(page);
    const counter = await refuseBrowserCheck(page, true);
    const input = await openChat(page);
    if (hasBrowser) {
      await input.evaluate(() => {
        localStorage.setItem("hse_chat_browser_token", "browser-e2e");
      });
    }
    await guestLogin(page).click();
    await expect(page.getByText(RATE_LIMIT_TEXT)).toBeVisible();
    expect(counter.checks).toBe(1);
    expect(browserTokens).toEqual(hasBrowser ? ["browser-e2e"] : []);
    await expect(page.getByText(/Не удалось войти через Telegram/u)).toHaveCount(0);
    if (!hasBrowser) {
      return;
    }
    await page.evaluate(() => {
      Object.assign(globalThis, { Telegram: { Login: { auth: () => undefined } } });
    });
    const change = page.getByRole("button", { name: "Сменить аккаунт" });
    await change.click();
    await expect(change).toHaveAttribute("aria-busy", "true");
    await expect(page.getByText(RATE_LIMIT_TEXT)).toBeHidden();
  });
}

test("interactive browser verification takes keyboard focus and restores it on Escape", async ({
  page,
}) => {
  await mockChat(page, { hasAllowance: false, isEmptyThread: true });
  await page.route("https://challenges.cloudflare.com/**", (route) =>
    route.fulfill({
      contentType: "application/javascript",
      body: "window.turnstile={ready:f=>f(),render:(host,opts)=>{opts['before-interactive-callback']();return 'fake';},reset:()=>{},remove:()=>{}};",
    }),
  );
  const input = await openChat(page);
  await input.fill("Проверка");
  await input.press("Enter");
  const dialog = page.getByRole("dialog", { name: "Подтверди, что ты не бот" });
  await expect(dialog.getByRole("button", { name: "Закрыть" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(input).toBeFocused();
});

for (const path of ["/calculus", "/"]) {
  test(`mobile ${path} loads the reader and chat code only when needed`, async ({ page }) => {
    const requested = new Set<string>();
    page.on("request", (request) => {
      requested.add(new URL(request.url()).pathname);
    });
    await page.clock.install();
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(path);
    await expect(page.locator("[data-page] h1")).toBeVisible();
    await page.clock.runFor(2000);
    expect(
      [...requested].filter(
        (path) =>
          path.includes("/features/lecture/page.tsx") ||
          path.includes("/shared/chat/runtime.tsx") ||
          path.includes("/shared/reader/tex-math.tsx"),
      ),
    ).toEqual([]);
  });
}

test("a guest can click before the SDK arrives and open Telegram with that click", async ({
  page,
}) => {
  await mockGuestChat(page);
  await page.route(telegramScript, async (route) => {
    await route.fulfill({
      contentType: "application/javascript",
      body: 'window.Telegram={Login:{auth:()=>{document.body.dataset.telegramActivation=String(navigator.userActivation.isActive); window.open("about:blank", "_blank");}}};',
    });
  });
  const release = await delayTelegram(page);
  await openChat(page);
  const login = guestLogin(page);
  await expect(login).toBeEnabled();
  await login.click();
  await expect(login).toHaveAttribute("aria-busy", "true");
  await expect(login).toBeDisabled();
  const popup = page.waitForEvent("popup");
  release();
  await (await popup).close();
  await expect(page.locator("body")).toHaveAttribute("data-telegram-activation", "true");
});

test("closing the chat cancels a login waiting for Telegram but keeps the preload", async ({
  page,
}) => {
  await mockGuestChat(page);
  const exchanges = await mockTelegramExchange(
    page,
    "window.Telegram={Login:{auth:(_options,callback)=>{document.body.dataset.telegramAuth='called';callback({id_token:'telegram-e2e'});}}};",
  );
  const release = await delayTelegram(page);
  const input = await openChat(page);
  const login = guestLogin(page);
  await login.click();
  await expect(login).toBeDisabled();
  await page.getByRole("button", { name: "Закрыть чат" }).click();
  await expect(input).toBeHidden();
  release();
  await page.waitForFunction(() => "Telegram" in globalThis);
  await page.getByTitle("Чат с ИИ").click();
  await expect(login).toBeEnabled();
  await expect(loginStatus(page)).toBeEmpty();
  await expect(page.locator("body")).not.toHaveAttribute("data-telegram-auth", "called");
  await login.click();
  await expect(page.getByText(/Ты вошел как Albert/u)).toBeVisible();
  expect(exchanges).toEqual(["browser-e2e"]);
});

test("a popup refusal despite active user activation releases login for another click", async ({
  page,
}) => {
  await mockGuestChat(page);
  const exchanges = await mockTelegramExchange(
    page,
    "window.Telegram={Login:{auth:(_options,callback)=>{if(window.open('about:blank')) callback({id_token:'telegram-e2e'});}}};",
  );
  const release = await delayTelegram(page);
  await openChat(page);
  await page.evaluate(() => {
    Object.defineProperty(globalThis.navigator, "userActivation", { value: { isActive: true } });
    globalThis.window.open = () => null;
  });
  const login = guestLogin(page);
  await login.click();
  release();
  await expect(loginStatus(page)).toHaveText("Нажми еще раз, чтобы открыть Telegram.");
  await expect(login).toBeEnabled();
  expect(exchanges).toHaveLength(0);
  await page.evaluate(() => {
    globalThis.window.open = () => globalThis.window;
  });
  await login.click();
  await expect(page.getByText(/Ты вошел как Albert/u)).toBeVisible();
  expect(exchanges).toEqual(["browser-e2e"]);
});

test("Telegram waits for another click when activation expires during loading", async ({
  page,
}) => {
  await mockGuestChat(page);
  const exchanges = await mockTelegramExchange(page);
  const release = await delayTelegram(page);
  await openChat(page);
  const login = guestLogin(page);
  await login.click();
  await page.evaluate(() => {
    Object.defineProperty(globalThis.navigator, "userActivation", { value: { isActive: false } });
  });
  release();
  await expect(login).toBeEnabled();
  await expect(page.getByText(/Нажми еще раз/u)).toBeVisible();
  expect(exchanges).toHaveLength(0);
  await login.click();
  await expect(page.getByText(/Ты вошел как Albert/u)).toBeVisible();
  expect(exchanges).toEqual(["browser-e2e"]);
});

const boxOf = async (locator: Locator) => {
  const box = await locator.boundingBox();
  if (box === null) {
    throw new Error("element has no box");
  }
  return box;
};

for (const width of [320, 390]) {
  test(`on a ${String(width)} px phone the header stays on screen and its «Чат» returns from a source`, async ({
    page,
  }) => {
    const mock = await mockTwoLectures(page);
    await page.setViewportSize({ width, height: 780 });
    await page.goto("/algebra/01_test");
    await page.getByTitle("Чат с ИИ").click();
    const input = page.getByRole("textbox", { name: "Сообщение в чат" });
    await input.fill("Вопрос");
    await input.press("Enter");
    await mock.received;
    mock.complete(undefined, "[Открыть раздел](/algebra/02_test#section)");
    const draft = "Черновик до перехода";
    await input.fill(draft);
    await page.getByRole("link", { name: "Открыть раздел" }).click();
    await expect(page).toHaveURL(/02_test#section$/u);
    await expect(page.getByRole("button", { name: "К чату" })).toHaveCount(0);
    const header = page.locator("[data-site-header]");
    await page.mouse.wheel(0, 600);
    // The header may be between two pages: no box yet is a reason to ask again, not to fail.
    await expect.poll(async () => (await header.boundingBox())?.y).toBe(0);
    const back = page.getByRole("button", { name: /^Назад:/u });
    await expect(back).toBeVisible();
    await expect(back).toContainText("лекция 1");

    await page.getByTitle("Чат с ИИ").click();
    await expect(input).toHaveValue(draft);
    await expect(page.getByRole("link", { name: "Открыть раздел" })).toBeInViewport();
    await page.keyboard.press("Escape");
    await expect(page.getByTitle("Чат с ИИ")).toHaveAttribute("aria-expanded", "false");
    await page.getByRole("button", { name: /^Назад:/u }).click();
    await expect(page).toHaveURL(/01_test$/u);
  });
}

test("«Ничего не нашлось» offers the chat: a new thread with the query as an unsent draft", async ({
  page,
}) => {
  const mock = await mockChat(page);
  await page.goto("/");
  await expect(page.locator("[data-page]")).toBeVisible();
  await page.getByRole("combobox", { name: "Поиск по конспектам" }).fill("несуществующий термин");
  await expect(page.getByRole("status").filter({ hasText: "Ничего не нашлось" })).toBeVisible();
  await page.getByRole("button", { name: "Спросить в чате" }).click();
  const input = page.getByRole("textbox", { name: "Сообщение в чат" });
  await expect(input).toHaveValue("несуществующий термин");
  await expect(page.locator(".ai-user")).toHaveCount(0);
  expect(mock.sent).toHaveLength(0);
});

test("a draft stays in the open chat on every page and after a reload", async ({ page }) => {
  await mockTwoLectures(page);
  await page.goto("/algebra/01_test");
  await page.getByTitle("Чат с ИИ").click();
  const input = page.getByRole("textbox", { name: "Сообщение в чат" });
  await input.fill("Недописанный вопрос");
  for (const name of ["Алгебра", "Конспекты ПИ ФКН 2026/27"]) {
    await page.getByRole("link", { name }).first().click();
    await expect(input).toHaveValue("Недописанный вопрос");
  }
  await page.reload();
  await expect(page.locator("[data-page]")).toBeVisible();
  // The browser's own reload is a new visit: the panel is closed, but nothing typed is lost.
  await expect(page.getByTitle("Чат с ИИ")).toHaveAttribute("aria-expanded", "false");
  await page.getByTitle("Чат с ИИ").click();
  await expect(input).toHaveValue("Недописанный вопрос");
});

test("a new version of the site brings back the open panel, its conversation and the draft", async ({
  page,
}) => {
  await mockChat(page);
  await page.goto("/");
  await expect(page.locator("[data-page]")).toBeVisible();
  const input = await openSavedChat(page);
  await expect(page.getByText(userQuestion)).toBeVisible();
  await input.fill("Недописанный вопрос");
  // What `reloadSite` leaves before it loads the new version; the switch of the worker has its own tests.
  await page.evaluate(() => {
    globalThis.sessionStorage.setItem("hse_site_reload", "true");
  });
  await page.reload();
  await expect(input).toBeVisible();
  await expect(page.getByText(userQuestion)).toBeVisible();
  await expect(input).toHaveValue("Недописанный вопрос");
  await page.reload();
  await expect(page.locator("[data-page]")).toBeVisible();
  await expect(page.getByTitle("Чат с ИИ")).toHaveAttribute("aria-expanded", "false");
});
