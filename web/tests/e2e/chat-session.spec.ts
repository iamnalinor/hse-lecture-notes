import { expect, type Page, test } from "@playwright/test";

import { sessionTokens } from "../support/session-tokens.ts";
import { mockChat, userQuestion } from "./support/chat.ts";
import { mockSiteData } from "./support/site-data.ts";

const tokens = sessionTokens();
const account = { tier: "default", user: { id: 1, name: "Albert" }, maxQuestionChars: 2000 };
const history = { thread: null, threads: [], requestedThreadMissing: false };

const prepare = async (page: Page, sessionToken: null | string) => {
  await mockSiteData(page);
  const mock = await mockChat(page, { isEmptyThread: true, sessionToken });
  await page.route("https://oauth.telegram.org/**", (route) =>
    route.fulfill({
      contentType: "application/javascript",
      body: "window.Telegram={Login:{auth:(_options,callback)=>callback({id_token:'telegram-e2e'})}};",
    }),
  );
  return mock;
};

const open = async (page: Page) => {
  await page.goto("/");
  await page.getByTitle("Чат с ИИ").click();
  const input = page.getByRole("textbox", { name: "Сообщение в чат" });
  await expect(input).toBeVisible();
  return input;
};

const respond = async (
  page: Page,
  path: string,
  response: (sent: string | undefined) => Promise<{ json: object; status?: number }>,
) => {
  await page.route(`http://127.0.0.1:8787/v1/${path}*`, async (route) => {
    const request = route.request();
    if (request.method() === "OPTIONS") {
      await route.fallback();
      return;
    }
    await route.fulfill({
      headers: { "access-control-allow-origin": "*" },
      ...(await response(request.headers()["x-session-token"])),
    });
  });
};

const storedToken = async (page: Page) =>
  await page.evaluate(() => {
    const auth = JSON.parse(globalThis.localStorage.getItem("hse_chat_auth") ?? "{}") as {
      sessionToken?: null | string;
    };
    return auth.sessionToken;
  });

test("a renewal during admission sends the question once with the fresh token", async ({
  page,
}) => {
  const mock = await prepare(page, tokens.original);
  await respond(page, "account", (sent) => {
    expect(sent).toBe(tokens.original);
    return Promise.resolve({ json: { ...account, renewedSessionToken: tokens.renewed } });
  });
  const input = await open(page);
  await input.fill(userQuestion);
  await input.press("Enter");
  await mock.received;
  expect(mock.sent).toMatchObject([{ text: userQuestion, sessionToken: tokens.renewed }]);
  mock.complete();
  await expect(page.getByText("Готовый ответ на вопрос.")).toBeVisible();
});

test("history in another tab renews the session without detaching a streaming answer", async ({
  page,
  context,
}) => {
  const mock = await prepare(page, tokens.original);
  await respond(page, "account", () => Promise.resolve({ json: account }));
  const input = await open(page);
  await input.fill(userQuestion);
  await input.press("Enter");
  await mock.received;
  mock.send({ type: "delta", text: "Начало ответа" });
  await expect(page.getByText("Начало ответа")).toBeVisible();
  const other = await context.newPage();
  const second = await prepare(other, null);
  await respond(other, "thread", (sent) => {
    expect(sent).toBe(tokens.original);
    return Promise.resolve({ json: { ...history, renewedSessionToken: tokens.renewed } });
  });
  const otherInput = await open(other);
  await expect.poll(() => storedToken(page)).toBe(tokens.renewed);
  expect(await storedToken(other)).toBe(tokens.renewed);
  await page.bringToFront();
  mock.complete(undefined, "Начало ответа и конец.");
  await expect(page.getByText("Начало ответа и конец.")).toBeVisible();
  await expect(page.getByText(userQuestion)).toBeVisible();
  await other.bringToFront();
  await otherInput.fill("Что дальше?");
  await otherInput.press("Enter");
  await second.received;
  expect(second.sent[0]).toMatchObject({ text: "Что дальше?", sessionToken: tokens.renewed });
  second.complete();
  await expect(other.getByText("Готовый ответ на вопрос.")).toBeVisible();
  await expect(page.getByText("Начало ответа и конец.")).toBeVisible();
});

for (const { kind, sessionToken, user } of [
  { kind: "the same", sessionToken: tokens.nextLogin, user: account.user },
  { kind: "another", sessionToken: tokens.otherAccount, user: { id: 2, name: "Other" } },
]) {
  test(`a delayed history renewal cannot overwrite a new login to ${kind} account`, async ({
    page,
    context,
  }) => {
    await prepare(page, tokens.original);
    const held = Promise.withResolvers<undefined>();
    const requested = Promise.withResolvers<undefined>();
    const sent: (string | undefined)[] = [];
    await respond(page, "thread", async (token) => {
      sent.push(token);
      if (sent.length === 1) {
        requested.resolve(undefined);
        await held.promise;
        return { json: { ...history, renewedSessionToken: tokens.renewed } };
      }
      return { json: history };
    });
    await open(page);
    await requested.promise;
    const other = await context.newPage();
    await prepare(other, null);
    await respond(other, "auth/telegram", () =>
      Promise.resolve({
        json: { ...account, user, browserToken: "browser-e2e", sessionToken },
      }),
    );
    await respond(other, "account", () => Promise.resolve({ json: { ...account, user } }));
    await open(other);
    await other.getByRole("button", { name: "Сменить аккаунт" }).click();
    await expect.poll(() => storedToken(page)).toBe(sessionToken);
    held.resolve(undefined);
    await expect.poll(() => sent).toEqual([tokens.original, sessionToken]);
    expect(await storedToken(page)).toBe(sessionToken);
    expect(await storedToken(other)).toBe(sessionToken);
  });
}

test("a real account expiry cancels the send and shows sign-in without a guest request", async ({
  page,
}) => {
  const mock = await prepare(page, tokens.original);
  await respond(page, "account", () =>
    Promise.resolve({ status: 401, json: { code: "session_expired" } }),
  );
  const input = await open(page);
  await input.fill(userQuestion);
  await input.press("Enter");
  await expect(page.getByRole("button", { name: "Войти", exact: true })).toBeVisible();
  expect(await storedToken(page)).toBeNull();
  expect(mock.sent).toHaveLength(0);
});
