import { expect, type Page, test } from "@playwright/test";
import { env } from "node:process";

import { mockChat } from "./support/chat.ts";
import { mockSiteData } from "./support/site-data.ts";

test.use({ serviceWorkers: "block" });

test("the contest header closes chat and restores the notes header on Back", async ({ page }) => {
  await mockSiteData(page);
  await mockChat(page);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await page.getByTitle("Чат с ИИ").click();
  await expect(page.getByRole("textbox", { name: "Сообщение в чат" })).toBeVisible();
  const launch = page.locator("[data-contests-link]");
  await launch.press("Enter");
  await expect(page.locator("header[data-header-mode=contests]")).toBeVisible();
  await expect(page.locator("html")).not.toHaveClass(/ai-open/u);
  await expect(page.locator("[data-morph-ghosts]")).toHaveCount(0);
  await page.goBack();
  await expect(launch).toBeVisible();
});

if (env["PLAYWRIGHT_BASE_URL"] === "http://localhost:4181" && env["BJ_DOCKER_LOGIN"] === "1") {
  test("one local account login opens the catalog and survives reload", async ({ page }) => {
    await page.goto("/aiya/");
    await page.locator("[data-contests-link]").click();
    await expect(page.locator('input[name="username"]')).toBeVisible();
    await expect(page.getByText("BJ Full", { exact: true })).toHaveCount(0);
    await page.locator('input[name="username"]').fill("bj-alice");
    await page.locator('input[name="password"]').fill("test-only-alice");
    await page.getByRole("button", { name: "Войти", exact: true }).click();
    await expect(page.getByText("BJ Full", { exact: true })).toBeVisible({ timeout: 30_000 });
    await expect(page).toHaveURL(/\/ejudge\/?$/u);
    const other = await page.context().newPage();
    try {
      await other.goto("/ejudge/");
      await expect(other.getByText("BJ Full", { exact: true })).toBeVisible({ timeout: 15_000 });
      await expect(other.locator('input[type="password"]')).toHaveCount(0);
    } finally {
      await other.close();
    }
    await page.reload();
    await expect(page.getByText("BJ Minimal", { exact: true })).toBeVisible({ timeout: 15_000 });
    await page.getByText("BJ Minimal", { exact: true }).click();
    await expect(page).toHaveURL(/\/ejudge\/contests\/2(?:\/|$)/u);
    await expect(page.locator('input[type="password"]')).toHaveCount(0);
  });
}

async function mockContestHeader(
  page: Page,
  {
    hasVariant = false,
    hasResubmission = false,
    shouldHoldCatalog = false,
    shouldHoldEntry = false,
    shouldHoldStatement = false,
    title = "BJ Minimal",
  } = {},
) {
  await mockSiteData(page);
  await mockChat(page);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.addInitScript((variant) => {
    localStorage.setItem(
      'hse:bj:account:["https://contest.solutions","/cgi-bin/new-client"]',
      JSON.stringify({
        instance: { origin: "https://contest.solutions", entryPath: "/cgi-bin/new-client" },
        user: { id: "1", login: variant ? "hse2611" : "test-account", displayName: "Test Account" },
        pair: { SID: "aaaaaaaaaaaaaaaa", EJSID: "bbbbbbbbbbbbbbbb" },
      }),
    );
  }, hasVariant);
  await page
    .context()
    .route(
      /(?:\/wsproxy\/worker\.ts|\/assets\/(?:bj\/)?worker-[^/]+\.js)(?:\?|$)/u,
      async (route) => {
        await route.fulfill({
          contentType: "application/javascript",
          body: `
        const name = ${JSON.stringify(title)};
        const id = 2;
        const login = ${hasVariant} ? "hse2611" : "test-account";
        const problem = { id: 1, short_name: "01-7", long_name: "Fixture task" };
        const previous = { run_id: 1, prob_id: 1, run_time: 100, status: 5 };
        const current = { run_id: 2, prob_id: 1, run_time: 200, status: 96 };
        const replies = {
          "user-contests-json": { contests: [{ id, name }] },
          "enter-contest-json": { contest_id: id, SID: "cccccccccccccccc", EJSID: "dddddddddddddddd", user_id: 1, user_login: login, ...(${hasVariant} && { user_name: "Test Account" }) },
          "contest-status-json": {
            contest: { id, name, is_started: true },
            problems: ${hasVariant} ? [problem] : [],
            compilers: ${env["FRONTEND_UPDATE_FIXTURE"] === "1"} ? [{ id: 1, short_name: "gcc", long_name: "GNU C", src_sfx: ".c" }] : [],
          },
          ...(${hasVariant} && {
            "problem-status-json": { problem, problem_status: { is_viewable: true, is_submittable: true, ...(${hasResubmission} && { best_run: 1, best_score: 0 }) } },
            "list-runs-json": { runs: ${hasResubmission} ? [current, previous] : [] },
            "run-status-json": { run: { ...current, status: 8 } },
          }),
        };
        self.onmessage = async ({ data }) => {
          if (data.type === "init") self.postMessage({ type: "ready" });
          if (data.type !== "send") return;
          const url = new URL(data.url);
          const action = new URLSearchParams(data.body === null ? "" : new TextDecoder().decode(data.body)).get("action");
          if (${shouldHoldEntry} && action === "enter-contest-json") await fetch("/__fixture/contest-entry");
          if (${shouldHoldStatement} && action === "problem-statement-json") await fetch("/__fixture/contest-statement");
          if (${hasVariant} && url.pathname.startsWith("/hse/") && url.pathname !== "/hse/") {
            await fetch("/__fixture/contest-variant");
          }
          if (${shouldHoldCatalog} && url.pathname === "/hse/") await fetch("/__fixture/public-catalog");
          const result = replies[action];
          const text = action === "problem-statement-json"
            ? "<p>Fixture statement</p>"
            : result
            ? JSON.stringify({ ok: true, result })
            : url.pathname === "/hse/"
              ? '<a href="/cgi-bin/new-client?contest_id=2">' + (${shouldHoldCatalog} ? 'Published contest' : name) + '</a>'
              : '<div class="main_phrase">Test Account [BJ Minimal]: Contest status</div>';
          const headers = [["content-type", result ? "application/json" : "text/html"]];
          self.postMessage({ type: "response", id: data.id, status: 200, url: data.url, headers, body: new TextEncoder().encode(text).buffer });
        };
      `,
        });
      },
    );
}

const workspaceGeometry = async (page: Page, statement: string, tests: string) => {
  // Read both boxes in the same animation frame. A section can be replaced during hydration.
  const geometry = await page.waitForFunction(
    (selectors) => {
      const boxes = selectors.map((selector) => {
        const rect = document.querySelector(selector)?.getBoundingClientRect();
        return rect === undefined
          ? null
          : { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
      });
      return boxes.every((box) => box !== null && box.width > 0 && box.height > 0) ? boxes : null;
    },
    [statement, tests],
  );
  try {
    return await geometry.jsonValue();
  } finally {
    await geometry.dispose();
  }
};

for (const { width, height, split } of [
  { width: 1440, height: 900, split: null },
  { width: 1440, height: 900, split: { listW: 288, stmtW: 502, bottomH: 240 } },
  { width: 1280, height: 500, split: { listW: 480, stmtW: 900, bottomH: 580 } },
  { width: 1100, height: 900, split: { listW: 480, stmtW: 900, bottomH: 580 } },
]) {
  test(`the statement placeholder matches the workspace at ${width}px (${split?.stmtW ?? "default"})`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await mockContestHeader(page, { shouldHoldEntry: true, shouldHoldStatement: true });
    if (split !== null) {
      await page.addInitScript((size) => {
        localStorage.setItem("bj:workspace-split", JSON.stringify(size));
      }, split);
    }
    const entering = Promise.withResolvers<boolean>();
    const releaseEntry = Promise.withResolvers<boolean>();
    const releaseStatement = Promise.withResolvers<boolean>();
    await page.route("**/__fixture/contest-entry", async (route) => {
      entering.resolve(true);
      await releaseEntry.promise;
      await route.fulfill({ status: 204 });
    });
    await page.route("**/__fixture/contest-statement", async (route) => {
      await releaseStatement.promise;
      await route.fulfill({ status: 204 });
    });
    try {
      await page.goto("/ejudge/contests/2");
      await entering.promise;
      const statement = '[role="status"][aria-label="Загрузка условия"]';
      const initial = await workspaceGeometry(
        page,
        `[data-bj-workspace-skeleton] ${statement}`,
        "[data-bj-workspace-skeleton-editor] > :last-child",
      );
      releaseEntry.resolve(true);
      await expect(
        page.locator("article[data-bj-statement]").getByRole("tab", { name: "Описание" }),
      ).toBeVisible();
      const mounted = await workspaceGeometry(
        page,
        `article[data-bj-statement] ${statement}`,
        '[aria-label="Изменить высоту панели тестов"] + div',
      );
      expect(mounted).toEqual(initial);
    } finally {
      releaseEntry.resolve(true);
      releaseStatement.resolve(true);
    }
  });
}

test("the mobile statement placeholder stays in place while the contest tabs open", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockContestHeader(page, { shouldHoldEntry: true });
  await page.emulateMedia({ reducedMotion: "no-preference" });
  const release = Promise.withResolvers<boolean>();
  await page.route("**/__fixture/contest-entry", async (route) => {
    await release.promise;
    await route.fulfill({ status: 204 });
  });
  try {
    await page.goto("/ejudge/contests/2");
    const loading = page.getByRole("status", { name: "Загрузка условия" });
    await expect(loading).toBeVisible();
    const initialY = (await loading.boundingBox())?.y;
    expect(initialY).toBeDefined();
    const samples = await page.evaluateHandle(() => {
      const positions: { readonly tabs: number; readonly statement: number }[] = [];
      let frame = 0;
      const measure = (): void => {
        const row = document.querySelector("[data-header-row2]");
        const skeleton = document.querySelector('[aria-label="Загрузка условия"]');
        if (row !== null && skeleton !== null) {
          positions.push({
            tabs: row.getBoundingClientRect().height,
            statement: skeleton.getBoundingClientRect().top,
          });
        }
        frame = requestAnimationFrame(measure);
      };
      measure();
      return {
        collect: () => {
          cancelAnimationFrame(frame);
          return positions;
        },
      };
    });
    release.resolve(true);
    await expect(page.locator("article[data-bj-statement]").getByRole("status")).toBeVisible();
    await expect(page.locator("[data-header-row2]")).toHaveCSS("height", "48px");
    const positions = await samples.evaluate(({ collect }) => collect());
    expect(positions.some(({ tabs }) => tabs > 0 && tabs < 48)).toBe(true);
    expect(new Set(positions.map(({ statement }) => statement))).toEqual(new Set([initialY]));
    expect((await loading.boundingBox())?.y).toBe(initialY);
    await expect(page.getByRole("navigation", { name: "Задачи" }).getByRole("button")).toHaveCount(
      0,
    );
    await expect(page.locator("[data-contest-task-strip-placeholder]:visible")).toHaveCount(0);
  } finally {
    release.resolve(true);
  }
});

test("the mobile task placeholders stay visible until the variant tasks arrive", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockContestHeader(page, { hasVariant: true, shouldHoldEntry: true });
  const entry = Promise.withResolvers<boolean>();
  const variant = Promise.withResolvers<boolean>();
  await page.route("**/__fixture/contest-entry", async (route) => {
    await entry.promise;
    await route.fulfill({ status: 204 });
  });
  await page.route("**/__fixture/contest-variant", async (route) => {
    await variant.promise;
    await route.fulfill({ status: 204 });
  });
  try {
    await page.goto("/ejudge/contests/2/problem/1");
    const strip = page.getByRole("navigation", { name: "Задачи" });
    const shell = page.locator(
      ":is([data-bj-workspace-skeleton] > :first-child, [data-contest-task-strip-placeholder])",
    );
    const row = shell.locator(":scope > div");
    const geometry = async () =>
      await row.evaluate((element) => {
        const { top, right } = element.getBoundingClientRect();
        const bars = [...element.children]
          .map((child) => child.getBoundingClientRect())
          .filter((bar) => bar.top === top);
        return { bars: bars.length, remaining: right - (bars.at(-1)?.right ?? 0) };
      });
    await expect(shell).toBeVisible();
    const before = await geometry();
    expect(before.bars).toBeGreaterThan(3);
    expect(before.remaining).toBeCloseTo(0, 0);
    const stripBounds = await shell.boundingBox();
    entry.resolve(true);
    await expect(strip).toBeVisible();
    await expect(strip.getByRole("button")).toHaveCount(0);
    expect(await geometry()).toEqual(before);
    expect(await strip.boundingBox()).toEqual(stripBounds);
    variant.resolve(true);
    await expect(strip.getByRole("button")).toHaveCount(1);
    await expect(shell).toHaveCount(0);
    expect(await strip.boundingBox()).toEqual(stripBounds);
  } finally {
    entry.resolve(true);
    variant.resolve(true);
  }
});

test("the contest breadcrumb and both logos keep their own styles and links", async ({
  page,
}, testInfo) => {
  await mockContestHeader(page);
  await page.goto("/ejudge/contests/2");
  const header = page.locator("header[data-header-mode=contests]");
  const crumb = header.getByRole("link", { name: "2 · BJ Minimal", exact: true });
  const site = header.getByRole("link", { name: "Конспекты ПИ ФКН", exact: true });
  const judge = header.locator('a[title="Все контесты"]');
  const slash = header.locator('[data-morph="slash"]');
  await expect(crumb).toHaveAttribute("href", "/ejudge/contests/2");
  await expect(crumb).toHaveCSS("font-weight", "600");
  await expect(crumb.locator(":scope > span")).toHaveCSS("mask-image", "none");
  await expect(site).toHaveAttribute("href", "/");
  await expect(judge).toHaveAttribute("href", /\/ejudge\/?$/u);

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.mouse.move(700, 500);
  const lightColor = await site.evaluate((link) => getComputedStyle(link).color);
  await expect(crumb).toHaveCSS("color", lightColor);
  await header.screenshot({ path: testInfo.outputPath("header-light.png") });
  for (const [name, hovered, other] of [
    ["hln", site, judge],
    ["better-judge", judge, site],
  ] as const) {
    await hovered.hover();
    await expect(hovered).toHaveCSS("opacity", "0.75");
    for (const item of [other, slash, crumb]) {
      await expect(item).toHaveCSS("opacity", "1");
    }
    await header.screenshot({ path: testInfo.outputPath(`header-hover-${name}.png`) });
    await page.mouse.move(700, 500);
    await expect(hovered).toHaveCSS("opacity", "1");
  }
  await page.getByRole("button", { name: "Темная тема", exact: true }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  const darkColor = await site.evaluate((link) => getComputedStyle(link).color);
  expect(darkColor).not.toBe(lightColor);
  await expect(crumb).toHaveCSS("color", darkColor);
  await header.screenshot({ path: testInfo.outputPath("header-dark.png") });

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(crumb).toBeVisible();
  await expect(crumb.getByText("2 ·", { exact: true })).toBeHidden();
  await expect(crumb.locator(":scope > span")).toHaveCSS("mask-image", "none");
  await expect(crumb).toHaveAttribute("href", "/ejudge/contests/2");
});

test("the contest breadcrumb fades only a clipped name", async ({ page }) => {
  const title = "Длинное название контеста по алгоритмам и алгоритмическим языкам";
  await mockContestHeader(page, { title });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/ejudge/contests/2");
  const crumb = page.getByRole("link", { name: `2 · ${title}`, exact: true });
  const box = crumb.locator(":scope > span");
  await expect(crumb).toHaveAttribute("title", `2 · ${title}`);
  await expect(box).toHaveCSS("mask-image", /linear-gradient/u);
  const shot = await box.screenshot();
  const hasVisibleStart = await box.evaluate(async (element, png) => {
    const image = element.ownerDocument.createElement("img");
    image.src = `data:image/png;base64,${png}`;
    await image.decode();
    const canvas = element.ownerDocument.createElement("canvas");
    canvas.width = Math.floor(image.width / 2);
    canvas.height = image.height;
    const context = canvas.getContext("2d");
    if (context === null) {
      throw new Error("Cannot sample contest title pixels");
    }
    context.drawImage(image, 0, 0);
    const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
    // The title box is transparent over the flat header; the top-left pixel is the paper colour.
    return pixels.some(
      (value, channel) =>
        channel % 4 !== 3 && Math.abs(value - (pixels[channel % 4] ?? value)) > 50,
    );
  }, shot.toString("base64"));
  expect(hasVisibleStart).toBe(true);
  await page.setViewportSize({ width: 1920, height: 900 });
  await expect(box).toHaveCSS("mask-image", "none");
});

test("the course contest link follows the materials without right alignment or overflow", async ({
  page,
}) => {
  await mockSiteData(page);
  await page.route("**/data/courses.json", async (route) => {
    await route.fulfill({
      json: {
        lectures: {
          aiya: [{ date: "2026-09-03", lecture: 1, title: "Тестовая лекция", week_id: "01_test" }],
        },
        programs: ["aiya"],
      },
    });
  });
  await page.clock.setFixedTime(new Date("2026-12-13T12:00:00Z"));
  await page.goto("/aiya/");
  const header = page.locator("header [data-contests-link]");
  const nav = page.getByRole("navigation", { name: "Материалы курса" });
  const button = nav.getByRole("link", { name: "Перейти в ejudge", exact: true });
  const programme = nav.getByRole("link", { name: "ПУД", exact: true });
  await expect(button).toHaveAttribute("href", "/ejudge/");
  for (const width of [320, 390, 1280]) {
    await page.setViewportSize({ width, height: 844 });
    const [bounds, programmeBounds, navBounds] = await Promise.all([
      button.boundingBox(),
      programme.boundingBox(),
      nav.boundingBox(),
    ]);
    if (bounds === null || programmeBounds === null || navBounds === null) {
      throw new Error("Missing course materials");
    }
    expect(bounds.width).toBeLessThan(navBounds.width);
    expect(await page.evaluate(() => globalThis.document.documentElement.scrollWidth)).toBe(width);
    if (width < 640) {
      await expect(header).toBeHidden();
      expect(bounds.x).toBe(navBounds.x);
      expect(bounds.y).toBeGreaterThan(programmeBounds.y);
    } else {
      await expect(header).toBeVisible();
      expect(bounds.y).toBe(programmeBounds.y);
      expect(bounds.x - (programmeBounds.x + programmeBounds.width)).toBeCloseTo(8, 0);
      const markPath = await header.locator("svg path").getAttribute("d");
      await expect(button.locator("svg path")).toHaveAttribute("d", markPath ?? "");
    }
  }
});

test("the login footnote opens the eJudge section of the current HSE README", async ({ page }) => {
  await mockSiteData(page);
  await page.goto("/ejudge/login");
  await expect(page.getByRole("link", { name: "Подробнее", exact: true })).toHaveAttribute(
    "href",
    "https://github.com/iamnalinor/hse-lecture-notes#ejudge",
  );
});

test("the site mark leaves eJudge before the optional study plan arrives", async ({ page }) => {
  await mockSiteData(page);
  const plan = Promise.withResolvers<boolean>();
  await page.route("**/data/curriculum.json", async (route) => {
    await plan.promise;
    await route.fulfill({ status: 404 });
  });
  await page.goto("/ejudge/login");
  await expect(page.getByRole("button", { name: "Войти", exact: true })).toBeVisible();
  try {
    await page.getByRole("link", { name: "Конспекты ПИ ФКН", exact: true }).click();
    await expect(page).toHaveURL("/");
    await expect(page).toHaveTitle("Конспекты ПИ ФКН");
    await expect(page.getByRole("heading", { name: "Курсы", exact: true })).toBeVisible();
  } finally {
    plan.resolve(true);
  }
  await page.goBack();
  await expect(page.getByRole("button", { name: "Войти", exact: true })).toBeVisible();
});

if (env["FRONTEND_UPDATE_FIXTURE"] === "1") {
  test.describe(() => {
    test.use({ serviceWorkers: "allow" });

    test("an open workspace preserves its draft across two static deployments", async ({
      context,
      page,
    }) => {
      await mockContestHeader(page, { hasVariant: true });
      await context.grantPermissions(["clipboard-read", "clipboard-write"]);
      await page.route("**/__fixture/contest-variant", async (route) => {
        await route.fulfill({ status: 204 });
      });
      await page.goto("/ejudge/contests/2");
      const run = page.getByRole("button", { name: "Запустить", exact: true });
      const output = page.getByRole("tabpanel", { name: "Вывод запуска" });
      const editor = page.locator(".monaco-editor .view-lines").first();
      const update = page.getByRole("button", { name: "Обновить", exact: true });
      const diagnostic = page.locator("[data-resource-diagnostic]");
      const code = '#include <stdio.h>\nint main(void) { puts("42"); }';
      await page.getByLabel("Загрузить файл").setInputFiles({
        name: "solution.c",
        mimeType: "text/plain",
        buffer: Buffer.from(code),
      });
      await expect(editor).toContainText('puts("42")');
      await expect
        .poll(
          async () =>
            await page.evaluate(() => globalThis.navigator.serviceWorker.controller !== null),
        )
        .toBe(true);
      await page.getByRole("button", { name: "Добавить тест" }).click();
      await run.click();
      // Runner 0.1.1 quotes file names with "…", later versions with «…».
      await expect(diagnostic).toContainText(
        /["«]native\.json["»] — запрос файла завершился с HTTP 404/u,
      );
      await expect(page.getByRole("button", { name: "Перезагрузить" })).toBeVisible();

      expect((await page.request.post("/__fixture/deploy-b")).status()).toBe(204);
      await page.evaluate(async () => {
        const registration = await globalThis.navigator.serviceWorker.ready;
        await registration.update();
      });
      await expect(update).toBeVisible({ timeout: 15_000 });
      await run.click();
      await expect(diagnostic).toContainText("HTTP 404");
      await expect(page.getByRole("button", { name: "Перезагрузить" })).toHaveCount(0);
      await expect(diagnostic).not.toContainText("test response");
      await diagnostic.locator("summary").click();
      await diagnostic.getByRole("button", { name: "Скопировать диагностику" }).click();
      await expect(diagnostic).toContainText("Диагностика скопирована");
      const text = await page.evaluate(async () => await globalThis.navigator.clipboard.readText());
      expect(text).toContain("HTTP 404");
      expect(text).not.toContain("test response");
      expect(text).not.toContain("stdio");
      await expect(editor).toContainText('puts("42")');
      expect((await page.request.post("/__fixture/restore-runner")).status()).toBe(204);
      await Promise.all([page.waitForEvent("load"), update.click()]);
      await expect(editor).toContainText('puts("42")');
      await run.click();
      await expect(output).toContainText("42", { timeout: 30_000 });
      await expect(diagnostic).toHaveCount(0);
    });
  });
}
test("opens a known statement before the public catalog updates its breadcrumb", async ({
  page,
}, testInfo) => {
  await mockContestHeader(page, { hasVariant: true, shouldHoldCatalog: true });
  await page.route("**/__fixture/contest-variant", async (route) => {
    await route.fulfill({ status: 204 });
  });
  const catalog = Promise.withResolvers<boolean>();
  await page.route("**/__fixture/public-catalog", async (route) => {
    await catalog.promise;
    await route.fulfill({ status: 204 });
  });
  try {
    await page.goto("/ejudge/contests/2/problem/1");
    const statement = page.getByText("Fixture statement", { exact: true });
    await expect(statement).toBeVisible();
    await expect(page.getByText(/Не удалось загрузить данные задачи/u)).toHaveCount(0);
    await expect(page.getByRole("link", { name: "2 · BJ Minimal" })).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath("statement-before-catalog.png") });
    catalog.resolve(true);
    await expect(page.getByRole("link", { name: "2 · Published contest" })).toBeVisible();
    await expect(statement).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath("statement-after-catalog.png") });
  } finally {
    catalog.resolve(true);
  }
});

test("tab title and icons follow Better Judge through history", async ({ page }) => {
  await mockSiteData(page);
  await mockChat(page);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  const icons = page.locator('head link[rel="icon"]');
  const notesIcons = await icons.evaluateAll((links) => links.map((link) => link.outerHTML));
  const launch = page.locator("[data-contests-link]");
  await launch.click();
  await expect(page.locator('input[name="username"]')).toBeVisible();
  await expect(page).toHaveTitle("Вход · Better Judge");
  await expect(icons).toHaveCount(1);
  await expect(icons).toHaveAttribute("href", /bj-favicon\.svg$/u);
  const icon = await page.request.get("/bj-favicon.svg");
  expect(icon.headers()["content-type"]).toContain("image/svg+xml");
  await page.goBack();
  await expect(launch).toBeVisible();
  await expect(page).toHaveTitle("Конспекты ПИ ФКН");
  expect(await icons.evaluateAll((links) => links.map((link) => link.outerHTML))).toEqual(
    notesIcons,
  );
  await page.goForward();
  await expect(page).toHaveTitle("Вход · Better Judge");
  await expect(icons).toHaveAttribute("href", /bj-favicon\.svg$/u);
});

test("the sidebar follows an accepted resubmission when best_run still points to WA", async ({
  page,
}) => {
  await mockContestHeader(page, { hasVariant: true, hasResubmission: true });
  await page.route("**/__fixture/contest-variant", async (route) => {
    await route.fulfill({ status: 204 });
  });
  await page.goto("/ejudge/contests/2/problem/1");
  await expect(page.getByText("Fixture statement", { exact: true })).toBeVisible();
  await expect(page).toHaveTitle("7. Fixture task · Better Judge");
  const task = page.locator('button[aria-current="true"]').filter({ hasText: "Fixture task" });
  await expect(task).toContainText("AC");
});
