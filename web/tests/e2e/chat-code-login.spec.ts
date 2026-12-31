import { expect, test } from "@playwright/test";

import { mockChat } from "./support/chat.ts";
import { mockSiteData } from "./support/site-data.ts";

const isTelegramDomain = (url: string): boolean => {
  try {
    const { hostname } = new URL(url);
    return (
      hostname === "telegram.org" ||
      hostname.endsWith(".telegram.org") ||
      hostname === "t.me" ||
      hostname.endsWith(".t.me")
    );
  } catch {
    return false;
  }
};

test("blocked Telegram: guest gets an answer, logs in by code, and makes no Telegram requests after SDK load fails", async ({
  page,
}) => {
  await mockSiteData(page);
  const mock = await mockChat(page, { isEmptyThread: true, visitor: "guest" });
  await page.route("https://challenges.cloudflare.com/**", async (route) => {
    await route.fulfill({
      contentType: "application/javascript",
      body: "window.turnstile={render:(_c,o)=>{const fire=()=>queueMicrotask(()=>o.callback('ts-e2e'));window.__tsFire=fire;fire();return 'e2e';},reset:()=>{window.__tsFire?.();},remove:()=>{}};",
    });
  });
  const telegramRequestsAfterFailure: string[] = [];
  let hasFailedLoginSdkLoad = false;

  await page.route("**/*", async (route) => {
    const url = route.request().url();
    if (!isTelegramDomain(url)) {
      await route.fallback();
      return;
    }
    if (hasFailedLoginSdkLoad) {
      telegramRequestsAfterFailure.push(url);
    }
    await route.abort("blockedbyclient");
  });

  await page.route("http://127.0.0.1:8787/v1/auth/telegram-code*", async (route) => {
    const request = route.request();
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
    if (request.method() === "GET") {
      await route.fulfill({
        status: 200,
        headers,
        json: { botUsername: "hse_notes_bot" },
      });
      return;
    }
    const payload = request.postDataJSON() as { code?: string };
    expect(payload).toEqual({ code: "482915" });
    await route.fulfill({
      status: 200,
      headers,
      json: {
        browserToken: "browser-e2e",
        sessionToken: "session-code-e2e",
        tier: "student",
        user: { id: 42, name: "Иван Студент" },
      },
    });
  });

  const migratedThread = {
    id: "t",
    title: "Предел",
    generatedTitle: "Предел",
    createdAt: Date.now(),
    updatedAt: Date.now(),
    messages: [
      {
        id: "u1",
        seq: 1,
        role: "user",
        status: "done",
        page: { course: "", docId: "" },
        contentTex: "Что такое предел?",
        quote: null,
        steps: [],
        runId: "r",
        createdAt: Date.now(),
        updatedAt: Date.now(),
        errorMessage: null,
      },
      {
        id: "a1",
        seq: 2,
        role: "assistant",
        status: "done",
        page: { course: "", docId: "" },
        contentTex: "Предел последовательности — это число.",
        quote: null,
        steps: [],
        runId: "r",
        createdAt: Date.now(),
        updatedAt: Date.now(),
        errorMessage: null,
      },
    ],
  };

  let hasCreatedThread = false;
  await page.route("http://127.0.0.1:8787/v1/thread*", async (route) => {
    const request = route.request();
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
    await route.fulfill({
      status: 200,
      headers,
      json: hasCreatedThread
        ? {
            thread: migratedThread,
            threads: [migratedThread],
            hasMore: false,
            requestedThreadMissing: false,
          }
        : {
            thread: null,
            threads: [],
            hasMore: false,
            requestedThreadMissing: false,
          },
    });
  });

  await page.route("http://127.0.0.1:8787/v1/account*", async (route) => {
    const request = route.request();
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
    await route.fulfill({
      status: 200,
      headers,
      json: {
        tier: "student",
        user: { id: 42, name: "Иван Студент" },
        maxQuestionChars: 2000,
      },
    });
  });

  await page.goto("/");
  await page.getByTitle("Чат с ИИ").click();
  const input = page.getByRole("textbox", { name: "Сообщение в чат" });
  await expect(input).toBeVisible();

  // Guest asks a question and gets an answer.
  await input.fill("Что такое предел?");
  await input.press("Enter");
  await mock.received;
  hasCreatedThread = true;
  mock.complete(undefined, "Предел последовательности — это число.");
  await expect(page.getByText("Предел последовательности — это число.")).toBeVisible();

  // Click "Войти" — SDK load fails, so the code dialog opens.
  await page.getByRole("button", { name: "Войти", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Вход через Telegram" });
  await expect(dialog).toBeVisible();
  hasFailedLoginSdkLoad = true;
  await expect(dialog.getByText("@hse_notes_bot", { exact: true })).toBeVisible();
  await expect(dialog.locator("a")).toHaveCount(0);

  let allowanceRequests = 0;
  page.on("request", (request) => {
    allowanceRequests += Number(request.url().endsWith("/v1/allowance"));
  });
  await page.evaluate(() => {
    const opened = globalThis.document.querySelector("dialog[open]");
    const states: string[] = [];
    const sample = (): void => {
      const now = globalThis.document.querySelector("dialog[open]");
      if (now !== null && now !== opened) {
        states.push("another dialog");
      }
      if ((now?.querySelector(".ai-code-otp.is-ok") ?? null) !== null) {
        states.push("accepted");
      }
      globalThis.document.documentElement.dataset["testDialogs"] = [...new Set(states)].join(",");
      globalThis.requestAnimationFrame(sample);
    };
    sample();
  });

  // Enter 6 digits with a space (as copied from the bot) -> auto-submits and signs in.
  const codeInput = dialog.getByLabel("Код из Telegram");
  await expect(codeInput).toBeFocused();
  await codeInput.fill("482 915");

  await expect(dialog.getByText("Готово, входим")).toBeVisible();
  expect(allowanceRequests).toBe(0);
  await expect(dialog).toBeHidden();
  // The accepted code stays in the same dialog, and no browser check starts under it.
  await expect(page.locator("html")).toHaveAttribute("data-test-dialogs", "accepted");
  await expect(page.getByRole("button", { name: "Войти", exact: true })).toHaveCount(0);
  await expect(page.getByText("Предел последовательности — это число.")).toBeVisible();
  expect(telegramRequestsAfterFailure).toEqual([]);
});

test.describe("mobile chat header touch areas", () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });

  test("header icon buttons have non-overlapping touch areas of at least 44 px", async ({
    page,
  }) => {
    await mockSiteData(page);
    await mockChat(page, { isEmptyThread: false });
    await page.goto("/");
    await page.getByTitle("Чат с ИИ").click();
    await expect(page.getByRole("textbox", { name: "Сообщение в чат" })).toBeVisible();

    const boxes = await page.locator(".ai-top .ai-icon-btn:visible").evaluateAll((elements) =>
      elements.map((el) => {
        const rect = el.getBoundingClientRect();
        return {
          label: el.getAttribute("aria-label") ?? "",
          left: rect.left,
          right: rect.right,
          width: rect.width,
          height: rect.height,
        };
      }),
    );
    expect(boxes.length).toBeGreaterThanOrEqual(2);
    for (const box of boxes) {
      expect(box.width, box.label).toBeGreaterThanOrEqual(44);
      expect(box.height, box.label).toBeGreaterThanOrEqual(44);
    }
    const sorted = boxes.toSorted((a, b) => a.left - b.left);
    for (let i = 1; i < sorted.length; i += 1) {
      const prev = sorted[i - 1];
      const curr = sorted[i];
      if (prev !== undefined && curr !== undefined) {
        expect(curr.left).toBeGreaterThanOrEqual(prev.right);
      }
    }
  });
});
