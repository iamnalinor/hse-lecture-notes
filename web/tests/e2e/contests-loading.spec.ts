import { expect, test } from "@playwright/test";

import { mockChat } from "./support/chat.ts";
import { mockSiteData } from "./support/site-data.ts";

test.use({ serviceWorkers: "block" });

for (const viewport of [
  { width: 1440, height: 950 },
  { width: 390, height: 844 },
]) {
  test(`eJudge keeps the first catalog row in place at ${viewport.width}px`, async ({
    page,
  }, testInfo) => {
    await page.setViewportSize(viewport);
    await mockSiteData(page);
    await mockChat(page);
    await page.addInitScript(() => {
      localStorage.setItem(
        'hse:bj:account:["https://contest.solutions","/cgi-bin/new-client"]',
        JSON.stringify({
          instance: { origin: "https://contest.solutions", entryPath: "/cgi-bin/new-client" },
          user: { id: "1", login: "test-account", displayName: "Test Account" },
          pair: { SID: "aaaaaaaaaaaaaaaa", EJSID: "bbbbbbbbbbbbbbbb" },
        }),
      );
      document.addEventListener("animationstart", (event) => {
        const target = event.target;
        if (
          event.animationName === "page-in" &&
          target instanceof HTMLElement &&
          target.matches("main:has(.bj-row, [data-bj-statement])")
        ) {
          target.dataset["contestFade"] = "";
        }
      });
    });
    const module = Promise.withResolvers<boolean>();
    const restore = Promise.withResolvers<boolean>();
    const restoreStarted = Promise.withResolvers<boolean>();
    const runs = Promise.withResolvers<boolean>();
    await page.route(
      /(?:\/contests\/(?:layout|loading)\.tsx|\/assets\/bj\/(?:layout|loading)-[^/]+\.js)(?:\?|$)/u,
      async (route) => {
        await module.promise;
        await route.continue();
      },
    );
    await page.route("**/__fixture/restore", async (route) => {
      restoreStarted.resolve(true);
      await restore.promise;
      await route.fulfill({ status: 204 });
    });
    await page.route("**/__fixture/runs", async (route) => {
      await runs.promise;
      await route.fulfill({ status: 204 });
    });
    await page.route(
      /(?:\/wsproxy\/worker\.ts|\/assets\/bj\/worker-[^/]+\.js)(?:\?|$)/u,
      async (route) => {
        await route.fulfill({
          contentType: "application/javascript",
          body: `
          const contests = [77, 102, 103, 104].map(id => ({ id, name: "Fixture contest " + id }));
          self.onmessage = async ({ data }) => {
            if (data.type === "init") self.postMessage({ type: "ready" });
            if (data.type !== "send") return;
            const url = new URL(data.url);
            const form = new URLSearchParams(data.body === null ? "" : new TextDecoder().decode(data.body));
            const action = form.get("action");
            const id = Number(form.get("contest_id") ?? 77);
            const name = "Fixture contest " + id;
            const problem = { id: 1, short_name: "A", long_name: "Fixture task" };
            const replies = {
              "user-contests-json": { contests },
              "enter-contest-json": { contest_id: id, SID: "cccccccccccccccc", EJSID: "dddddddddddddddd", user_id: 1, user_login: "test-account", user_name: "Test Account" },
              "contest-status-json": { contest: { id, name, is_started: true }, problems: [problem] },
              "problem-status-json": { problem, problem_status: { is_viewable: true } },
              "problem-statement-json": { problem, statement: "<p>Fixture statement</p>" },
              "list-runs-json": { runs: [] },
            };
            if (action === "user-contests-json") await fetch("/__fixture/restore");
            if (action === "list-runs-json") await fetch("/__fixture/runs");
            const result = replies[action];
            const text = result
              ? JSON.stringify({ ok: true, result })
              : url.pathname === "/hse/"
                ? contests.map(({ id, name }) => '<a href="/cgi-bin/new-client?contest_id=' + id + '">' + name + '</a>').join("")
                : '<div class="main_phrase">Test Account [Fixture contest 77]: Contest status</div>';
            const headers = [["content-type", result ? "application/json" : "text/html"]];
            self.postMessage({ type: "response", id: data.id, status: 200, url: data.url, headers, body: new TextEncoder().encode(text).buffer });
          };
        `,
        });
      },
    );

    await page.goto("/aiya/");
    const entry =
      viewport.width < 600
        ? page.getByRole("link", { name: "Перейти к контестам", exact: true })
        : page.locator("[data-contests-link]");
    await entry.click();
    const skeleton = page.getByRole("status", { name: "Загрузка контестов" });
    const row = page.locator("#content :is(.bj-row, [data-contest-entry-row])").first();
    try {
      await expect(skeleton).toBeVisible({ timeout: 2500 });
      await expect(skeleton.locator(":is(.bj-row, [data-contest-entry-row])")).toHaveCount(4);
      const entryBounds = await row.boundingBox();
      await page.screenshot({ path: testInfo.outputPath("catalog.png") });
      module.resolve(true);
      await restoreStarted.promise;
      await expect(skeleton).toBeVisible();
      expect(await row.boundingBox()).toEqual(entryBounds);
      restore.resolve(true);
      await expect(page.getByRole("status", { name: "Загрузка задач" }).first()).toBeVisible();
      expect(await row.boundingBox()).toEqual(entryBounds);
      await page.screenshot({ path: testInfo.outputPath("statuses.png") });
      runs.resolve(true);
      await expect(page.getByRole("link", { name: /Задача A/u }).first()).toBeVisible();
      expect(await row.boundingBox()).toEqual(entryBounds);
      await expect(page.getByRole("heading", { name: /Предстоящие|Идут|Закрыты/u })).toHaveCount(0);
      await expect(
        page.getByText("Дедлайн", { exact: true }).filter({ visible: true }),
      ).toHaveCount(viewport.width >= 768 ? 1 : 0);
      await expect(page.locator("[data-contest-fade]")).toHaveCount(0);
      await expect(page.locator("input[autocomplete=current-password]")).toHaveCount(0);
      await page.screenshot({ path: testInfo.outputPath("loaded.png") });

      await page.reload({ waitUntil: "commit" });
      await expect(page.getByRole("link", { name: /Задача A/u }).first()).toBeVisible();
      expect(await row.boundingBox()).toEqual(entryBounds);
      await page
        .getByRole("link", { name: /Задача A/u })
        .first()
        .click();
      await expect(page.locator("article[data-bj-statement]")).toBeVisible();
      await expect(page.locator("[data-contest-fade]")).toHaveCount(0);
    } finally {
      module.resolve(true);
      restore.resolve(true);
      runs.resolve(true);
    }
  });
}
