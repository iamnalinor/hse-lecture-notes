import { expect, type Page, test } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import type * as LocalRun from "./support/local-run.ts";

import { mockSiteData } from "./support/site-data.ts";

declare global {
  function recordViolation(directive: string): Promise<void>;
}

const dist = new URL("../../dist/", import.meta.url);
const shell = readFileSync("dist/shell.html", "utf8");
const base = /href="([^"]*)favicon\.svg"/u.exec(shell)?.[1] ?? "/";
const site = `http://localhost${base}`;
const hasData = existsSync("dist/data/courses.json");

test.use({ serviceWorkers: "block" });

const observe = async (page: Page) => {
  const violations: string[] = [];
  await page.exposeFunction("recordViolation", (directive: string) => {
    violations.push(directive);
  });
  await page.addInitScript(() => {
    document.addEventListener("securitypolicyviolation", (event) => {
      void globalThis.recordViolation(event.effectiveDirective);
    });
  });
  return violations;
};

test.beforeEach(async ({ page }) => {
  // Serve dist directly, including raw compressed runner parts. No requests leave the browser.
  // WebKit also intercepts blob: workers on a catch-all route. Keep those local to the sandbox.
  await page.route(/^https?:/u, async (route) => {
    const url = new URL(route.request().url());
    if (!url.href.startsWith(site)) {
      await route.abort();
      return;
    }
    const path = url.pathname.slice(base.length);
    const file = new URL(path === "" || path.endsWith("/") ? `${path}index.html` : path, dist);
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- URL resolution is restricted to the static build.
    if (!file.href.startsWith(dist.href) || !existsSync(file)) {
      await route.fulfill({ status: 404, path: fileURLToPath(new URL("404.html", dist)) });
      return;
    }
    await route.fulfill({ path: fileURLToPath(file) });
  });
  if (!hasData) {
    await mockSiteData(page);
  }
  await page.route("https://www.googletagmanager.com/gtag/js?*", async (route) => {
    await route.fulfill({
      contentType: "text/javascript",
      body: 'void fetch("https://www.google-analytics.com/g/collect")',
    });
  });
  await page.route("https://www.google-analytics.com/g/collect", async (route) => {
    await route.fulfill({ headers: { "Access-Control-Allow-Origin": "*" }, body: "" });
  });
});

/** The site adds a query against the browser cache. */
const telegramScript = "https://oauth.telegram.org/js/telegram-login.js*";

test("home, Analytics and chat widgets load under CSP", async ({ page }) => {
  const violations = await observe(page);
  await page.route(telegramScript, async (route) => {
    await route.fulfill({
      contentType: "text/javascript",
      body: 'window.Telegram={Login:{auth(){}}}; document.body.dataset.telegramReady="true";',
    });
  });
  await page.route("https://challenges.cloudflare.com/**", async (route) => {
    if (route.request().isNavigationRequest()) {
      await route.fulfill({ contentType: "text/html", body: "widget" });
      return;
    }
    await route.fulfill({
      contentType: "text/javascript",
      body: `window.turnstile={ready:f=>f(),render:container=>{
      const frame=document.createElement("iframe");
      frame.src="https://challenges.cloudflare.com/widget";
      container.append(frame);
      return "test";
    }}`,
    });
  });
  const analytics = page.waitForResponse("https://www.google-analytics.com/g/collect");
  const telegram = page.waitForResponse(telegramScript);
  const widget = page.waitForResponse("https://challenges.cloudflare.com/widget");
  await page.goto(site);
  await expect(page.locator("[data-page]")).toBeVisible();
  await page.getByTitle("Чат с ИИ").click();
  await expect(page.getByRole("textbox", { name: "Сообщение в чат" })).toBeVisible();
  await Promise.all([analytics, telegram, widget]);
  await expect(page.locator("body")).toHaveAttribute("data-telegram-ready", "true");
  await expect(page.getByRole("button", { name: "Войти", exact: true })).toBeEnabled();
  expect(violations).toEqual([]);
});

test("a blocked Telegram in-app request offers a code and prevents a second SDK call", async ({
  page,
}) => {
  const violations = await observe(page);
  await page.route(telegramScript, async (route) => {
    await route.fulfill({
      contentType: "text/javascript",
      body: `let calls = 0;
        window.Telegram = { Login: { auth() {
          document.body.dataset.loginCalls = String(++calls);
          void fetch("https://oauth.telegram.org/inapp").catch(() => {});
        } } };`,
    });
  });
  await page.route("https://challenges.cloudflare.com/**", async (route) => {
    await route.fulfill({
      contentType: "text/javascript",
      body: "window.turnstile={render:()=> 'pending',reset:()=>{}};",
    });
  });
  await page.route("**/v1/auth/telegram-code", async (route) => {
    await route.fulfill({
      headers: { "access-control-allow-origin": "*" },
      json: { botUsername: "hse_notes_bot" },
    });
  });
  await page.goto(site);
  await page.getByTitle("Чат с ИИ").click();
  const login = page.getByRole("button", { name: "Войти", exact: true });
  const dialog = page.getByRole("dialog", { name: "Вход через Telegram" });
  for (let click = 0; click < 2; click += 1) {
    await login.click();
    await expect(dialog).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(login).toBeEnabled();
  }
  await expect(page.locator("body")).toHaveAttribute("data-login-calls", "1");
  expect(violations).toContain("connect-src");
});

if (hasData) {
  for (const source of ["current", "legacy"]) {
    test(`a prerendered lecture hydrates with a ${source} fragment`, async ({ page }) => {
      if (source === "legacy") {
        await page.route(`${site}data/algebra/01_sep03_matrices/fragment.html`, async (route) => {
          await route.fulfill({ path: "public/data/algebra/01_sep03_matrices/fragment.html" });
        });
      }

      const violations = await observe(page);
      await page.goto(`${site}algebra/01_sep03_matrices/`);
      await expect(page.locator(".prose-notes").first()).toBeVisible();
      await expect(page.locator('meta[http-equiv="Content-Security-Policy"]')).toHaveCount(1);
      await page.getByRole("button", { name: "Темная тема" }).click();
      await expect(page.getByRole("button", { name: "Светлая тема" })).toBeVisible();
      expect(violations).toEqual([]);
    });
  }
  test("direct fragment navigation has a script-free policy", async ({ page }) => {
    const violations = await observe(page);
    await page.goto(`${site}data/algebra/01_sep03_matrices/fragment.html`);
    await expect(page.locator("section").first()).toBeVisible();
    await expect(page.locator('head meta[http-equiv="Content-Security-Policy"]')).toHaveAttribute(
      "content",
      /^default-src 'none'/u,
    );
    expect(violations).toEqual([]);
  });
}

test("the eJudge shell runs C inside the sandbox under CSP", async ({ page }) => {
  test.setTimeout(90_000);
  const violations = await observe(page);
  // eslint-disable-next-line sonarjs/no-os-command-from-path -- Use the same Bun executable as the web build.
  const bundle = execFileSync("bun", [
    "build",
    fileURLToPath(new URL("support/local-run.ts", import.meta.url)),
    "--target=browser",
  ]);
  const url = `${site}local-run.js`;
  await page.route(url, async (route) => {
    await route.fulfill({ contentType: "text/javascript", body: bundle });
  });
  await page.goto(`${site}ejudge/`);
  await expect(page.locator('input[name="username"]')).toBeVisible();
  const report = await page.evaluate(
    async ({ url: moduleUrl, assets }) => {
      // eslint-disable-next-line unicorn/consistent-function-scoping -- Playwright serializes this callback without its outer scope.
      const isRunner = (value: unknown): value is typeof LocalRun =>
        typeof value === "object" &&
        value !== null &&
        "runLocal" in value &&
        typeof value.runLocal === "function";
      const runner: unknown = await import(moduleUrl);
      if (!isRunner(runner)) {
        throw new Error("Missing browser runner entry");
      }
      return await runner.runLocal(assets);
    },
    { url, assets: `${base}bj/runner/` },
  );
  expect(report).toMatchObject({ kind: "executed", tests: [{ verdict: "OK", stdout: "42\n" }] });
  expect(violations).toEqual([]);
});

test("the 404 fallback blocks an untrusted inline script", async ({ page }) => {
  const violations = await observe(page);
  await page.goto(`${site}ejudge/missing/`);
  await page.evaluate(() => {
    const script = globalThis.document.createElement("script");
    script.textContent = 'document.documentElement.dataset.injected="yes"';
    globalThis.document.head.append(script);
  });
  await expect.poll(() => violations).toEqual(["script-src-elem"]);
  await expect(page.locator("html")).not.toHaveAttribute("data-injected");
});

test("SRI blocks a substituted entry script and names it in the console", async ({ page }) => {
  await page.route(/\/assets\/index-[\w-]+\.js$/u, async (route) => {
    await route.fulfill({
      contentType: "application/javascript",
      body: 'document.documentElement.dataset.entrySubstituted = "yes"',
    });
  });
  const reported = page.waitForEvent("console", (entry) =>
    /^Failed to load «.*\/assets\/index-/u.test(entry.text()),
  );
  await page.goto(site);
  await reported;
  await expect(page.getByRole("button", { name: "Обновить", exact: true })).toBeVisible();
  await expect(page.locator("[data-resource-diagnostic]")).toHaveCount(0);
  await expect(page.locator("html")).not.toHaveAttribute("data-entry-substituted", "yes");
});

for (const mode of ["unavailable", "denied"] as const) {
  test(`a runner diagnostic stays manually copyable when the clipboard is ${mode}`, async ({
    page,
  }) => {
    await page.addInitScript((scenario) => {
      Object.defineProperty(globalThis.navigator, "clipboard", {
        value:
          scenario === "unavailable"
            ? undefined
            : {
                writeText: () =>
                  Promise.reject(
                    new DOMException(
                      "Запись отклонена политикой браузера. Token=clipboard-fixture",
                      "NotAllowedError",
                    ),
                  ),
              },
      });
    }, mode);
    await page.route(/\/assets\/index-[\w-]+\.js$/u, async (route) => {
      await route.fulfill({
        contentType: "application/javascript",
        body: 'document.documentElement.dataset.entrySubstituted = "yes"',
      });
    });
    await page.goto(site);
    await expect(page.getByRole("button", { name: "Обновить", exact: true })).toBeVisible();
    // The page has no React here: only the inline script shows what a local run reports.
    await page.evaluate(`dispatchEvent(new CustomEvent("hln:resource-diagnostic", {
      detail: { message: "Failed to load local runner asset. HTTP 404", source: "runner" },
    }))`);

    const diagnostic = page.locator("[data-resource-diagnostic]");
    const original = diagnostic.locator("p");
    await expect(original).toContainText("HTTP 404");
    const originalText = await original.textContent();
    await expect(page.locator("html")).not.toHaveAttribute("data-entry-substituted", "yes");
    // Measure the open disclosure, not an intermediate frame of its height transition.
    await page.emulateMedia({ reducedMotion: "reduce" });
    await diagnostic.locator("summary").click();
    const before = await diagnostic.boundingBox();
    const opening = page.waitForEvent("dialog");
    const clicking = diagnostic.getByRole("button", { name: "Скопировать диагностику" }).click();
    const dialog = await opening;
    const message = dialog.message();
    await dialog.accept();
    await clicking;
    expect(dialog.type()).toBe("alert");
    expect(message).toContain("Не удалось скопировать");
    expect(message).toContain(
      mode === "unavailable"
        ? "Clipboard API unavailable"
        : "NotAllowedError · Запись отклонена политикой браузера.",
    );
    expect(message).not.toContain("clipboard-fixture");
    expect(await page.evaluate(() => globalThis.getSelection()?.toString())).toBe(originalText);
    await expect(diagnostic.getByRole("button", { name: "Диагностика скопирована" })).toHaveCount(
      0,
    );
    expect((await diagnostic.boundingBox())?.height).toBe(before?.height);
    expect(await original.textContent()).toBe(originalText);
  });
}

test("SRI blocks a substituted entry stylesheet", async ({ page }) => {
  await page.route(/\/assets\/index-[\w-]+\.css$/u, async (route) => {
    await route.fulfill({
      contentType: "text/css",
      body: "html { --substituted-css: yes; }",
    });
  });
  const reported = page.waitForEvent("console", (entry) =>
    /^Failed to load «.*\/assets\/index-.*\.css»/u.test(entry.text()),
  );
  await page.goto(site);
  await reported;
  await expect(page.getByRole("button", { name: "Обновить", exact: true })).toBeVisible();
  expect(
    await page
      .locator("html")
      .evaluate((element) => getComputedStyle(element).getPropertyValue("--substituted-css")),
  ).toBe("");
});

test("the import map blocks a substituted lazy module", async ({ page, browserName }) => {
  // Exercise the client-rendered error page even when local builds prerender the home page.
  await page.route(site, async (route) => {
    await route.fulfill({ path: "dist/ejudge/login/index.html" });
  });
  const lazyPage = /\/assets\/page-[\w-]+\.js$/u;
  const intercepted = page.waitForRequest(lazyPage);
  await page.route(lazyPage, async (route) => {
    await route.fulfill({
      contentType: "application/javascript",
      body: 'document.documentElement.dataset.lazySubstituted = "yes"; export const Component = () => null;',
    });
  });
  const reason =
    browserName === "webkit" ? "Dynamic module integrity check failed" : "dynamic import failed";
  const reported = page.waitForEvent("console", (entry) => entry.text().includes(reason));
  await page.goto(site);
  await intercepted;
  await reported;
  await expect(page.locator("html")).not.toHaveAttribute("data-lazy-substituted", "yes");
  // The page names what failed; the banner offers one refresh and no diagnostics.
  await expect(page.locator("[data-resource-diagnostic]")).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Не получилось открыть страницу" })).toBeVisible();
  await expect(page.getByText("Не удалось загрузить код страницы.")).toBeVisible();
  const refresh = page.getByRole("button", { name: "Обновить", exact: true });
  await expect(refresh).toHaveCount(1);
  await page.unroute(lazyPage);
  await Promise.all([page.waitForEvent("load"), refresh.click()]);
  await expect(page.locator("[data-page]")).toBeVisible();
  await expect(page.locator("[data-resource-diagnostic]")).toHaveCount(0);
});
