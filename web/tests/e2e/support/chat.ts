import { type Cookie, expect, type Locator, type Page } from "@playwright/test";

import { mockMessageStream } from "./chat-stream.ts";

export const suggestion = "Какие правила блокирующего экзамена по алгебре?";
export const userQuestion = "Почему так?";
export const savedAnswer = "Производная квадрата равна удвоенному аргументу.";
const now = Date.now();
const user = {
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
};
const answer = {
  ...user,
  id: "a",
  seq: 2,
  role: "assistant",
  contentTex: savedAnswer,
  suggestion,
};
const thread = {
  id: "t",
  title: "Производная",
  generatedTitle: "Производная",
  messages: [user, answer],
  createdAt: now,
  updatedAt: now,
};

/** The relay's copy of the allowance, as the Worker sets it; the browser keeps it only from a credentialed answer. */
export const relayCookie = {
  name: "hse_allowance",
  value: "allowance-e2e",
};
const RELAY_API = "http://127.0.0.1:8787";

/** A visit opens a new chat; the saved conversation is one click away, in history. */
export const openSavedChat = async (
  page: Page,
  title: string = thread.generatedTitle,
): Promise<Locator> => {
  await page.getByTitle("Чат с ИИ").click();
  const input = page.getByRole("textbox", { name: "Сообщение в чат" });
  await expect(input).toBeVisible();
  await page.getByRole("button", { name: "История чатов" }).click();
  await page
    .getByRole("group", { name: "История чатов" })
    .getByRole("button", { name: title })
    .click();
  return input;
};

/** Real browser/UI and HTTP streaming; external authentication/model services are deterministic fixtures. */
export const mockChat = async (
  page: Page,
  {
    hasAllowance = true,
    isContextLimited = false,
    isEmptyThread = false,
    sessionToken = "session-e2e",
    shouldHoldMeta = false,
    visitor: initialVisitor,
  }: {
    readonly hasAllowance?: boolean;
    readonly isContextLimited?: boolean;
    readonly isEmptyThread?: boolean;
    /** A second tab shares the first tab's storage instead of seeding it again. */
    readonly sessionToken?: null | string;
    readonly shouldHoldMeta?: boolean;
    readonly visitor?: "guest";
  } = {},
) => {
  const savedThread = { ...thread, contextLimited: isContextLimited };
  const hasAccount = initialVisitor !== "guest";
  const visitor = hasAccount
    ? { tier: "default", user: { id: 1, name: "Albert" } }
    : { tier: "guest", user: null };
  await page.route("https://challenges.cloudflare.com/**", async (route) => {
    await route.fulfill({
      contentType: "application/javascript",
      body: "window.turnstile={ready:f=>f(),render:()=> 'e2e',execute:()=>{},reset:()=>{},remove:()=>{}};",
    });
  });
  await page.addInitScript(
    ({ seedSession, seedAllowance }) => {
      if (seedSession === null || globalThis.top !== globalThis.self) {
        return;
      }
      localStorage.setItem(
        "hse_chat_auth",
        JSON.stringify({
          browserToken: "browser-e2e",
          sessionToken: seedSession,
          tier: "default",
          user: { id: 1, name: "Albert" },
          allowanceToken: seedAllowance ? "allowance-e2e" : null,
          allowanceExpiresAt: seedAllowance ? Date.now() + 3_600_000 : 0,
        }),
      );
    },
    { seedSession: hasAccount ? sessionToken : null, seedAllowance: hasAllowance },
  );
  await page.route("http://127.0.0.1:8787/**", async (route) => {
    const request = route.request();
    // `/v1/allowance` is sent with credentials (the eJudge relay's cookie): CORS then needs the
    // exact origin that asked and the headers named, a wildcard is not accepted.
    const headers = {
      "access-control-allow-credentials": "true",
      "access-control-allow-headers":
        request.headers()["access-control-request-headers"] ?? "content-type",
      "access-control-allow-methods": "GET,POST,OPTIONS",
      "access-control-allow-origin": request.headers()["origin"] ?? "*",
    };
    if (request.method() === "OPTIONS") {
      await route.fulfill({ status: 204, headers });
      return;
    }
    const isThread = request.url().includes("/v1/thread");
    const json = isThread
      ? {
          thread: isEmptyThread ? null : savedThread,
          threads: isEmptyThread ? [] : [savedThread],
          hasMore: false,
          requestedThreadMissing: false,
        }
      : {
          allowanceExpiresAt: Date.now() + 3_600_000,
          allowanceToken: "allowance-e2e",
          browserToken: "browser-e2e",
          ...visitor,
        };
    // The relay's copy of the allowance travels as a first-party cookie scoped to the relay path.
    const relaySetCookie = `${relayCookie.name}=${relayCookie.value}; HttpOnly; SameSite=Lax; Path=/v1/ejudge/ws; Max-Age=1800`;
    await route.fulfill({
      status: 200,
      headers: isThread ? headers : { ...headers, "set-cookie": relaySetCookie },
      json,
    });
  });
  const stream = await mockMessageStream(page, shouldHoldMeta);
  return {
    ...stream,
    /** The relay's cookie the browser kept, read for the relay path itself. */
    relayCookies: (): Promise<Cookie[]> => page.context().cookies(`${RELAY_API}/v1/ejudge/ws`),
    complete: (errorMessage?: string, answerText = "Готовый ответ на вопрос.") => {
      const isError = errorMessage !== undefined;
      const text = isError ? "" : answerText;
      if (text !== "") {
        stream.send({ type: "delta", text });
      }
      stream.send({
        type: "done",
        runId: "r",
        status: isError ? "error" : "done",
        text,
        errorMessage: errorMessage ?? null,
        steps: [],
        block: null,
        degraded: { active: false },
        suggestion: isError ? null : suggestion,
      });
      stream.end();
    },
  };
};
