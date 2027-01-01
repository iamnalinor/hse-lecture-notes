import { expect, type Page, type Route, test } from "@playwright/test";

const LECTURE = "algebra/01_sep03_matrices/";
const MISSING = "unknown-preview-entry-test/";
const CATALOG = "ejudge/";
const CONTEST = "ejudge/2/tasks/A/";
const NOT_FOUND = "Такой страницы нет";

const holdEntry = async (page: Page) => {
  const gate = Promise.withResolvers<undefined>();
  const handler = async (route: Route) => {
    await gate.promise;
    try {
      await route.continue();
    } catch {
      // Requests from superseded navigations abort before the gate opens.
    }
  };
  await page.route(/\/assets\/.*\.js$/u, handler);
  await page.addInitScript(() => {
    const doc = globalThis.document;
    const sample = () => {
      const root = doc.querySelector("#root");
      if (root === null) {
        return;
      }
      doc.documentElement.dataset["testSampled"] = "";
      const content = root.querySelector(":scope[data-route] > :first-child");
      if (content !== null && content.getClientRects().length > 0) {
        doc.documentElement.dataset["testPrerenderPainted"] = "";
      }
    };
    // WebKit can defer animation frames on an empty shell until modules load.
    doc.addEventListener("readystatechange", sample, { once: true });
    const frame = () => {
      sample();
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  });
  return () => {
    gate.resolve(undefined);
    void page.unroute(/\/assets\/.*\.js$/u, handler);
  };
};

const waitForEntryFrame = async (page: Page): Promise<void> => {
  await page.waitForFunction(
    () =>
      document.readyState !== "loading" &&
      Object.hasOwn(document.documentElement.dataset, "testSampled"),
    undefined,
    { polling: 50 },
  );
};

test.describe("first frames with the app modules held", () => {
  test.use({ serviceWorkers: "block", colorScheme: "dark", reducedMotion: "reduce" });

  for (const [path, name] of [
    ["?entry=test#courses", /Конспекты лекций/u],
    [`${LECTURE}index.html?entry=test#matritsy`, /Матрицы и операции над ними/u],
  ] as const) {
    test(`paints and hydrates ${path}`, async ({ page }) => {
      const release = await holdEntry(page);
      const heading = page.getByRole("heading", { level: 1, name });
      try {
        expect((await page.goto(path, { waitUntil: "commit" }))?.status()).toBe(200);
        await expect(heading).toBeVisible();
        await expect(page.locator("html")).toHaveAttribute("data-test-prerender-painted", "");
        const original = await heading.elementHandle();
        release();
        await page.getByRole("button", { name: "Светлая тема" }).click();
        await expect(page.getByRole("button", { name: "Темная тема" })).toBeVisible();
        expect(await heading.evaluate((node, before) => node === before, original)).toBe(true);
      } finally {
        release();
      }
    });
  }

  for (const [width, hasAccount] of [
    [390, true],
    [390, false],
    [1440, true],
    [1440, false],
  ] as const) {
    test(`paints the eJudge catalog entry at ${String(width)}px (saved account: ${String(hasAccount)})`, async ({
      page,
    }) => {
      await page.setViewportSize({ height: 900, width });
      if (hasAccount) {
        await page.addInitScript(() => {
          localStorage.setItem(
            'hse:bj:account:["https://contest.solutions","/cgi-bin/new-client"]',
            JSON.stringify({
              instance: { origin: "https://contest.solutions", entryPath: "/cgi-bin/new-client" },
              pair: { EJSID: "bbbbbbbbbbbbbbbb", SID: "aaaaaaaaaaaaaaaa" },
              user: { displayName: "Private fixture name", id: "1", login: "private-fixture" },
            }),
          );
        });
      }
      const release = await holdEntry(page);
      const root = page.locator("#root");
      const checkFrame = async (): Promise<void> => {
        await waitForEntryFrame(page);
        await expect(root.locator('header[data-header-mode="contests"]')).toBeVisible();
        await expect(
          page.getByRole("status", {
            name: hasAccount ? "Загрузка контестов" : "Загрузка формы входа",
          }),
        ).toBeVisible();
        await expect(root.locator("[data-contest-entry-row]:visible")).toHaveCount(
          hasAccount ? 4 : 0,
        );
        await expect(root).not.toContainText(
          /private-fixture|Private fixture name|aaaaaaaaaaaaaaaa|bbbbbbbbbbbbbbbb/u,
        );
        expect(await root.evaluate((node) => getComputedStyle(node, "::before").content)).toBe(
          "none",
        );
      };
      try {
        await page.goto("aiya/", { waitUntil: "commit" });
        const entry =
          width === 390
            ? page.getByRole("link", { name: "Перейти в ejudge", exact: true })
            : page.locator("[data-contests-link]");
        await Promise.all([
          page.waitForEvent(
            "response",
            (response) =>
              response.request().isNavigationRequest() &&
              new URL(response.url()).pathname.endsWith(CATALOG),
          ),
          entry.click(),
        ]);
        await checkFrame();
        expect((await page.reload({ waitUntil: "commit" }))?.status()).toBe(200);
        await checkFrame();
        if (!hasAccount) {
          await page.evaluate(() => {
            const root = globalThis.document.documentElement;
            const sample = (): void => {
              const status = globalThis.document.querySelector<HTMLElement>(
                "#content [data-contest-entry-login]",
              );
              if (
                globalThis.document.querySelector('form input[autocomplete="current-password"]') !==
                null
              ) {
                return;
              }
              if (status === null || status.getClientRects().length === 0) {
                root.dataset["testLoginBlank"] = "";
              }
              globalThis.requestAnimationFrame(sample);
            };
            globalThis.requestAnimationFrame(sample);
          });
          release();
          await expect(page.locator('form input[autocomplete="current-password"]')).toBeVisible({
            timeout: 15_000,
          });
          await expect(page.locator("html")).not.toHaveAttribute("data-test-login-blank", "");
        }
      } finally {
        release();
      }
    });
  }

  for (const [path, status, skeleton] of [
    [MISSING, 404, false],
    [CONTEST, 200, true],
  ] as const) {
    for (const isBadFallback of [false, true]) {
      test(`${path} first frame and reload (${isBadFallback ? "wrong HTML" : "preview response"})`, async ({
        page,
        request,
      }) => {
        if (isBadFallback) {
          const home = await request.get("./");
          expect(home.ok()).toBe(true);
          await page.route(`**/${path}`, async (route) => {
            await route.fulfill({ response: home });
          });
        }
        const release = await holdEntry(page);
        const firstFrame = async () => {
          await waitForEntryFrame(page);
          await expect(page.locator("html")).not.toHaveAttribute("data-test-prerender-painted", "");
          if (isBadFallback) {
            await expect(page.locator("#root[data-route] > :first-child")).toBeHidden();
          } else {
            await expect(page.locator("#root[data-route]")).toHaveCount(0);
          }
          expect(
            await page
              .locator("#root")
              .evaluate((root) => getComputedStyle(root, "::before").content),
          ).toBe(skeleton ? '""' : "none");
        };
        try {
          expect((await page.goto(path, { waitUntil: "commit" }))?.status()).toBe(
            isBadFallback ? 200 : status,
          );
          await firstFrame();
          expect((await page.reload({ waitUntil: "commit" }))?.status()).toBe(
            isBadFallback ? 200 : status,
          );
          await firstFrame();
        } finally {
          release();
        }
        if (skeleton) {
          await expect(page.getByRole("link", { name: "К контестам" })).toBeVisible();
        } else {
          await expect(page.getByRole("heading", { name: NOT_FOUND })).toBeVisible();
        }
      });
    }
  }

  test("normalizes index.html before showing a lecture without a server redirect", async ({
    page,
    request,
  }) => {
    const lecture = await request.get(LECTURE);
    await page.route(`**/${LECTURE}index.html?test=1`, async (route) => {
      await route.fulfill({ response: lecture });
    });
    const release = await holdEntry(page);
    try {
      await page.goto(`${LECTURE}index.html?test=1#matritsy`, { waitUntil: "commit" });
      await expect(page).toHaveURL(new RegExp(`${LECTURE}\\?test=1#matritsy$`, "u"));
      await expect(
        page.getByRole("heading", { level: 1, name: /Матрицы и операции над ними/u }),
      ).toBeVisible();
    } finally {
      release();
    }
  });
});

test.describe("the chat opened before the app starts", () => {
  test.use({ serviceWorkers: "block" });

  test("stays in place while React takes it over", async ({ page }) => {
    // A width the reader chose earlier: the panel must open with it, not take it later.
    await page.addInitScript(() => {
      globalThis.localStorage.setItem("hse_chat_width", "560px");
    });
    const release = await holdEntry(page);
    try {
      await page.goto("./", { waitUntil: "commit" });
      await page.getByTitle("Чат с ИИ").click();
      const panel = page.locator("#ai-panel");
      await expect(panel).toBeVisible();
      await expect(panel).toHaveCSS("width", "560px");
      await panel.evaluate(async (node) => {
        await Promise.all(node.getAnimations().map((animation) => animation.finished));
        const { left } = node.getBoundingClientRect();
        const root = globalThis.document.documentElement;
        const sample = (): void => {
          const current = globalThis.document.querySelector("#ai-panel");
          if (current === null || Math.abs(current.getBoundingClientRect().left - left) > 1) {
            root.dataset["testChatMoved"] = "";
          }
          globalThis.requestAnimationFrame(sample);
        };
        sample();
      });
      release();
      await expect(page.getByRole("textbox", { name: "Сообщение в чат" })).toBeVisible();
      await expect(panel).toHaveCount(1);
      await expect(page.locator("html")).not.toHaveAttribute("data-test-chat-moved", "");
    } finally {
      release();
    }
  });
});

test("the service worker serves the catalog entry HTML on reload", async ({ page }) => {
  await page.goto(CATALOG);
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  await page.goto(CATALOG, { waitUntil: "commit" });
  // Playwright cannot read a compressed service worker response in Firefox, so watch the parsed HTML.
  await page.addInitScript(() => {
    const doc = globalThis.document;
    new MutationObserver((_records, observer) => {
      if (doc.querySelector("[data-judge-catalog-shell]") === null) {
        return;
      }
      doc.documentElement.dataset["testCatalogShell"] = "";
      observer.disconnect();
    }).observe(doc, { childList: true, subtree: true });
  });
  const response = await page.reload({ waitUntil: "commit" });
  expect(response?.fromServiceWorker()).toBe(true);
  await expect(page.locator("html")).toHaveAttribute("data-test-catalog-shell", "");
});

test("uses a real 404 online and reopens the lecture by index.html offline", async ({
  context,
  page,
}) => {
  await page.goto(LECTURE);
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  const lecture = page.getByRole("heading", { level: 1, name: /Матрицы и операции над ними/u });
  await expect(lecture).toBeVisible();
  expect((await page.reload())?.fromServiceWorker()).toBe(true);
  await expect(lecture).toBeVisible();

  const missing = await page.goto(MISSING);
  expect(missing?.fromServiceWorker()).toBe(true);
  expect(missing?.status()).toBe(404);
  await expect(page.getByRole("heading", { name: NOT_FOUND })).toBeVisible();

  await context.setOffline(true);
  const offline = await page.goto(`${LECTURE}index.html?entry=offline#matritsy`);
  expect(offline?.fromServiceWorker()).toBe(true);
  await expect(lecture).toBeVisible();
  await expect(page.locator("#root")).toHaveAttribute("data-route", LECTURE.slice(0, -1));
  await expect(page.getByRole("button", { name: /^(Светлая|Темная) тема$/u })).toBeVisible();
});
