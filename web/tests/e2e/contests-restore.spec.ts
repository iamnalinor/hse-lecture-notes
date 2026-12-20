import { expect, type Page, test } from "@playwright/test";
import { env } from "node:process";

import { mockChat } from "./support/chat.ts";
import { mockSiteData } from "./support/site-data.ts";

test.use({ serviceWorkers: "block" });

const site = new URL(env["PLAYWRIGHT_BASE_URL"] ?? "http://127.0.0.1:4173/");
const basePath = site.pathname.replace(/\/$/u, "");

const privateData = "fixture-secret@example.test password=fixture-pass int main() {}";
const snapshotKey = 'hse:bj:account:["https://contest.solutions","/cgi-bin/new-client"]';
const otherAccountKey = 'hse:bj:account:["https://judge.example.test","/cgi-bin/new-client"]';
const draftKey = ["bj", "draft", "https://contest.solutions", "/cgi-bin/new-client", "1", "A", "1"]
  .map((part) => encodeURIComponent(part))
  .join(":");
const draft = JSON.stringify({ code: "print(42)" });
const directPath = "/ejudge/contests/1/runs?view=all#fixture";
const session = { SID: "0123456789abcdef", EJSID: "abcdef0123456789" };
const fixtureContact = "Примеров, notice@example.test";
const fixtureSecrets = [
  "fixture-form-pass",
  "fixture-sid",
  "fixture-token",
  "fixture-cookie",
  "fixture-auth",
];
const browserReason = `Браузер прервал проверку профиля ${fixtureContact} · password=${fixtureSecrets[0]} · Сверка TLS`;
const pageWorkerReason = `Канал чтения для ${fixtureContact} закрыт · пароль="${fixtureSecrets[0]}"&SID=${fixtureSecrets[1]} · EJSID=${session.EJSID} · JWT sessionToken=${fixtureSecrets[2]} · Cookie: sid=${fixtureSecrets[3]}; other=cookie-payload · Authorization: Bearer ${fixtureSecrets[4]}`;
const workerReason = `${pageWorkerReason} · Повтор после сбоя ${session.SID}`;

const mockRestore = async (
  page: Page,
  failure:
    | "browser"
    | "catalog-http"
    | "catalog-timeout"
    | "catalog-worker"
    | "child"
    | "expired"
    | "group-429"
    | "group-http"
    | "group-worker"
    | "http"
    | "http-429"
    | "timeout"
    | "transport"
    | "worker-details",
  {
    allowanceStatus,
    path = "/ejudge/",
    retryAfter,
    workerErrorKind = "offline",
  }: {
    readonly allowanceStatus?: number;
    readonly path?: string;
    readonly retryAfter?: string;
    readonly workerErrorKind?: "offline" | "protocol";
  } = {},
) => {
  await mockSiteData(page, basePath);
  const shouldCheckAllowance = allowanceStatus !== undefined || failure === "browser";
  await mockChat(page, shouldCheckAllowance ? { visitor: "guest" } : {});
  if (shouldCheckAllowance) {
    await page.route("https://challenges.cloudflare.com/**", async (route) => {
      await route.fulfill({
        contentType: "application/javascript",
        body: `
          let onToken;
          const deliver = () => queueMicrotask(() => onToken("fixture-turnstile-token"));
          window.turnstile = {
            ready: callback => callback(),
            render: (_element, options) => {
              onToken = options.callback;
              deliver();
              return "fixture";
            },
            execute: () => {}, reset: deliver, remove: () => {}
          };`,
      });
    });
  }
  if (failure === "browser") {
    await page.addInitScript((reason) => {
      const fetch = globalThis.fetch.bind(globalThis);
      const intercept: typeof globalThis.fetch = async (input, init) => {
        if (typeof input === "string" && input.endsWith("/v1/allowance")) {
          throw new TypeError(reason);
        }
        return await fetch(input, init);
      };
      Object.defineProperty(globalThis, "fetch", {
        configurable: true,
        value: intercept,
      });
    }, browserReason);
  }
  if (allowanceStatus !== undefined) {
    await page.route("http://127.0.0.1:8787/v1/allowance", async (route) => {
      const headers = {
        "access-control-allow-credentials": "true",
        "access-control-allow-headers": "content-type",
        "access-control-allow-methods": "POST,OPTIONS",
        "access-control-allow-origin": route.request().headers()["origin"] ?? "*",
      };
      await route.fulfill(
        route.request().method() === "OPTIONS"
          ? { status: 204, headers }
          : {
              status: allowanceStatus,
              headers,
              json: { message: privateData },
            },
      );
    });
  }
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.addInitScript(
    ({ draft, draftKey, login, otherAccountKey, pair, snapshotKey }) => {
      if (
        globalThis.window.top !== globalThis.window ||
        globalThis.sessionStorage.getItem("fixture-account-seeded") !== null
      ) {
        return;
      }
      globalThis.sessionStorage.setItem("fixture-account-seeded", "1");
      const snapshot = JSON.stringify({
        instance: {
          origin: "https://contest.solutions",
          entryPath: "/cgi-bin/new-client",
        },
        pair,
        user: { id: "1", login, displayName: "Test Account" },
      });
      const otherSnapshot = JSON.stringify({
        pair,
        user: { id: "1", login, displayName: "Test Account" },
      });
      localStorage.setItem(snapshotKey, snapshot);
      localStorage.setItem(otherAccountKey, otherSnapshot);
      localStorage.setItem(draftKey, draft);
    },
    {
      draft,
      draftKey,
      login: failure.startsWith("group-") ? "hse2611" : "test-account",
      otherAccountKey,
      pair: session,
      snapshotKey,
    },
  );
  // Keep the real restore, provider, and transport on the page. The worker supplies test replies
  // in place of remote libcurl transfers and never opens a network connection.
  await page.route(
    /(?:\/wsproxy\/worker\.ts|\/assets\/(?:bj\/)?worker-[^/]+\.js)(?:\?|$)/u,
    async (route) => {
      await route.fulfill({
        contentType: "application/javascript",
        body: `
        const failure = ${JSON.stringify(failure)};
        const privateData = ${JSON.stringify(privateData)};
        const workerReason = ${JSON.stringify(workerReason)};
        const workerErrorKind = ${JSON.stringify(workerErrorKind)};
        const pageWorkerReason = ${JSON.stringify(pageWorkerReason)};
        const retryAfter = ${JSON.stringify(retryAfter)};
        const login = failure.startsWith("group-") ? "hse2611" : "test-account";
        let failed = false;
        let recoverPageWorker = false;
        if (failure.endsWith("-worker")) {
          const channel = new BroadcastChannel("fixture-hse-page");
          channel.onmessage = () => { recoverPageWorker = true; };
        }
        self.onmessage = ({ data }) => {
          if (data.type === "init") {
            self.postMessage({ type: "ready" });
          }
          if (data.type !== "send") return;
          const { id, url } = data;
          if (failure === "timeout") return;
          const pathname = new URL(url).pathname;
          const isCatalog = pathname === "/hse/";
          const isGroupFailure = failure.startsWith("group-") && pathname === "/hse/261/";
          if (failure === "catalog-timeout" && isCatalog) {
            self.postMessage({
              type: "error", id, errorKind: "timeout", retryable: true, reason: "timeout"
            });
            return;
          }
          if (
            failure === "worker-details" ||
            (failure === "catalog-worker" && isCatalog && !recoverPageWorker) ||
            (failure === "group-worker" && isGroupFailure && !recoverPageWorker)
          ) {
            failed = true;
            self.postMessage({
              type: "error", id, errorKind: workerErrorKind, retryable: false,
              reason: "transport_error", curlCode: null,
              diagnostic: failure === "worker-details" ? workerReason : pageWorkerReason
            });
            return;
          }
          if (failure === "transport") {
            self.postMessage({
              type: "error", id, errorKind: "offline", retryable: false, curlCode: 60, reason: "curl_60"
            });
            return;
          }
          const requestBody = data.body === null ? "" : new TextDecoder().decode(data.body);
          const action = new URLSearchParams(requestBody).get("action");
          const shouldFail = failure === "child"
            ? action === "contest-status-json"
            : failure === "catalog-http" ? isCatalog
            : ["http", "http-429"].includes(failure) && action === "user-contests-json" && !failed;
          if (shouldFail) failed = true;
          const failureStatus = failure.endsWith("-429") ? 429 : isGroupFailure ? 403 : 503;
          const failGroupHttp = isGroupFailure && failure !== "group-worker";
          const status = failGroupHttp || shouldFail ? failureStatus : 200;
          const name = "Fixture contest";
          const expired = failure === "expired" && action === "user-contests-json"
            && new URLSearchParams(requestBody).get("SID") === ${JSON.stringify(session.SID)};
          const replies = {
            "login-json": {
              SID: "cccccccccccccccc", EJSID: "dddddddddddddddd",
              user_id: 1, user_login: "test-account",
            },
            "user-contests-json": { contests: [{ id: 1, name }] },
            "enter-contest-json": {
              contest_id: 1,
              SID: "aaaaaaaaaaaaaaaa",
              EJSID: "bbbbbbbbbbbbbbbb",
              user_id: 1,
              user_login: login,
              user_name: "Test Account",
            },
            "contest-status-json": { contest: { id: 1, name, is_started: true }, problems: [] },
            "list-runs-json": { runs: [] },
          };
          const result = replies[action];
          const html = {
            "/hse/": '<a href="/cgi-bin/new-client?contest_id=1">Fixture contest</a>',
            "main-page": '<div class="main_phrase">Test Account [Fixture contest]: Contest status</div>',
          };
          const text = shouldFail || failGroupHttp ? privateData : expired
            ? JSON.stringify({ ok: false, error: { num: 148, symbol: "ERR_INV_SESSION" } })
            : result === undefined
            ? (html[action ?? new URL(url).pathname] ?? '<html lang="ru"><body></body></html>')
            : JSON.stringify({ ok: true, result });
          const headers = [["content-type", result === undefined ? "text/html" : "application/json"]];
          if (status === 429 && retryAfter !== undefined) headers.push(["Retry-After", retryAfter]);
          const body = new TextEncoder().encode(text).buffer;
          self.postMessage({ type: "response", id, status, url: url + "?SID=fixture-url-secret", headers, body });
        };
      `,
      });
    },
  );
  await page.goto(new URL(path.replace(/^\//u, ""), site).href);
};

const expectDiagnostic = async (page: Page, summary: string) => {
  const panel = page.getByRole("alert").filter({ hasText: summary });
  await expect(panel.getByText(summary, { exact: true })).toBeVisible({
    timeout: 20_000,
  });
  await panel.getByRole("button", { name: "Скопировать ошибку" }).click();
  const clipboard = await page.evaluate(
    async () => await globalThis.navigator.clipboard.readText(),
  );
  expect(clipboard).toBe(summary);
  const visible = await panel.innerText();
  for (const secret of [
    privateData,
    "fixture-secret",
    session.SID,
    session.EJSID,
    "fixture-url-secret",
    "cookie-payload",
    ...fixtureSecrets,
  ]) {
    expect(visible).not.toContain(secret);
    expect(clipboard).not.toContain(secret);
  }
  return panel;
};

test("restore shows and copies the HTTP failure, then a retry restores the account", async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 320, height: 844 });
  await mockRestore(page, "http");
  const panel = await expectDiagnostic(
    page,
    "HTTP 503 on https://contest.solutions/cgi-bin/new-register by user-contests-json",
  );
  const bounds = await panel.boundingBox();
  const content = await page.locator("#content").boundingBox();
  if (bounds === null || content === null) {
    throw new Error("Missing the restore panel or available content area");
  }
  expect(bounds.x + bounds.width / 2).toBeCloseTo(content.x + content.width / 2, 0);
  expect(bounds.y + bounds.height / 2).toBeCloseTo(content.y + content.height / 2, 0);
  const login = panel.getByRole("button", {
    name: "Войти заново",
    exact: true,
  });
  const retry = panel.getByRole("button", { name: "Повторить", exact: true });
  await expect(login).toHaveClass(/bg-ink/u);
  await expect(retry).toHaveClass(/bg-card/u);
  const loginBox = await login.boundingBox();
  const retryBox = await retry.boundingBox();
  expect(loginBox).not.toBeNull();
  expect(retryBox).not.toBeNull();
  expect(loginBox?.height).toBe(retryBox?.height);
  expect(retryBox?.x).toBeLessThan(loginBox?.x ?? 0);
  await expect(retry.locator("svg")).toHaveAttribute("aria-hidden", "true");
  await retry.focus();
  await page.keyboard.press("Tab");
  await expect(login).toBeFocused();
  expect(await page.evaluate(() => globalThis.document.documentElement.scrollWidth)).toBe(320);
  await page.screenshot({ path: testInfo.outputPath("restore-http.png") });
  await retry.click();
  await expect(panel).toBeHidden();
  await expect(page.getByRole("heading", { name: "Контесты" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Fixture contest", exact: true })).toBeVisible();
  await expect(page.locator("input[autocomplete=current-password]")).toHaveCount(0);
});

test("restore shows and copies the transport code", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockRestore(page, "transport");
  await expectDiagnostic(
    page,
    "offline (curl_60) on https://contest.solutions/cgi-bin/new-register by user-contests-json",
  );
  await page.screenshot({
    path: testInfo.outputPath("restore-transport-mobile.png"),
  });
});

test("restore shows and copies the 15 second deadline", async ({ page }, testInfo) => {
  await mockRestore(page, "timeout");
  await expectDiagnostic(
    page,
    "15 s timeout on https://contest.solutions/cgi-bin/new-register by user-contests-json",
  );
  await expect(page.getByRole("heading", { name: "Таймаут запроса к серверу" })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("restore-timeout.png") });
});

test("restore keeps the catalog open when a child contest status fails transiently", async ({
  page,
}) => {
  await mockRestore(page, "child");
  await expect(page.getByRole("heading", { name: "Контесты" })).toBeVisible({
    timeout: 20_000,
  });
  await expect(page.getByRole("link", { name: "Fixture contest", exact: true })).toBeVisible();
});

for (const { failure, summary } of [
  {
    failure: "catalog-http",
    summary: "HTTP 503 on https://contest.solutions/hse/ by hse-catalog",
  },
  {
    failure: "catalog-timeout",
    summary: "timeout (8000 ms) on https://contest.solutions/hse/ by hse-catalog",
  },
] as const) {
  test(`shows and copies catalog ${failure} diagnostics`, async ({ page }, testInfo) => {
    await mockRestore(page, failure);
    await expectDiagnostic(page, summary);
    await page.screenshot({
      path: testInfo.outputPath(`catalog-${failure}.png`),
    });
  });
}

for (const [status, kind] of [
  [401, "offline"],
  [403, "forbidden"],
  [429, "rateLimited"],
  [503, "offline"],
] as const) {
  test(`shows and copies the allowance HTTP ${String(status)}`, async ({ page }, testInfo) => {
    await mockRestore(page, "http", { allowanceStatus: status });
    await expectDiagnostic(
      page,
      `${kind} (POST /v1/allowance · HTTP ${String(status)}) on https://contest.solutions/cgi-bin/new-register by user-contests-json`,
    );
    await page.screenshot({
      path: testInfo.outputPath(`allowance-${String(status)}.png`),
    });
  });
}

const localCases = [
  {
    failure: "browser",
    reason: `Браузер прервал проверку профиля ${fixtureContact} · password=[redacted] · Сверка TLS`,
  },
  {
    failure: "worker-details",
    reason: `Канал чтения для ${fixtureContact} закрыт · пароль=[redacted]&SID=[redacted] · EJSID=[redacted] · JWT sessionToken=[redacted] · Cookie: [redacted] · Authorization: [redacted] · Повтор после сбоя [redacted]`,
  },
] as const;
for (const { failure, reason } of localCases) {
  test(`restore copies the ${failure} reason with credential fields removed`, async ({
    page,
  }, testInfo) => {
    await mockRestore(page, failure);
    await expectDiagnostic(
      page,
      `offline (${reason}) on https://contest.solutions/cgi-bin/new-register by user-contests-json`,
    );
    await page.screenshot({
      path: testInfo.outputPath(`restore-${failure}.png`),
    });
  });
}

const expectPreservedData = async (page: Page) => {
  const values = await page.evaluate(
    ({ draftKey, otherAccountKey }) => ({
      draft: globalThis.localStorage.getItem(draftKey),
      otherAccount: globalThis.localStorage.getItem(otherAccountKey),
    }),
    { draftKey, otherAccountKey },
  );
  expect(values.draft).toBe(draft);
  expect(values.otherAccount).toBe(
    JSON.stringify({
      pair: session,
      user: { id: "1", login: "test-account", displayName: "Test Account" },
    }),
  );
};

const expectLoginDestination = async (page: Page) => {
  await expect(page.locator("input[autocomplete=current-password]")).toBeVisible();
  expect(new URL(page.url()).searchParams.get("next")).toBe(directPath);
  await page.locator('input[name="username"]').fill("test-account");
  await page.locator('input[name="password"]').fill("fixture-form-pass");
  await page.getByRole("button", { name: "Войти", exact: true }).click();
  await expect(page).toHaveURL((url) => url.pathname + url.search + url.hash === directPath);
  await expectPreservedData(page);
};

test("a temporary restore failure offers manual login and returns to the original direct link", async ({
  page,
}) => {
  await mockRestore(page, "http", { path: directPath });
  const panel = await expectDiagnostic(
    page,
    "HTTP 503 on https://contest.solutions/cgi-bin/new-register by user-contests-json",
  );
  expect(
    await page.evaluate((key) => globalThis.localStorage.getItem(key) !== null, snapshotKey),
  ).toBe(true);
  await panel.getByRole("button", { name: "Войти заново" }).click();
  await expectLoginDestination(page);
});

test("a confirmed expired session goes straight to the login form with the direct link", async ({
  page,
}) => {
  await mockRestore(page, "expired", { path: directPath });
  await expect(page.locator("input[autocomplete=current-password]")).toBeVisible();
  expect(
    await page.evaluate((key) => globalThis.localStorage.getItem(key), snapshotKey),
  ).toBeNull();
  await expectLoginDestination(page);
});

test("the restore diagnostic retains a reported HTTP 429 wait", async ({ page }) => {
  await mockRestore(page, "http-429", { retryAfter: "30" });
  const panel = await expectDiagnostic(
    page,
    "HTTP 429 on https://contest.solutions/cgi-bin/new-register by user-contests-json",
  );
  await expect(
    panel.getByRole("button", { name: /^Повторить через (?:2\d|30) с$/u }),
  ).toBeDisabled();
});

for (const retryAfter of [undefined, "30"] as const) {
  test(`the HSE HTTP 429 diagnostic copies ${retryAfter === undefined ? "only the status without a wait" : "the server wait"}`, async ({
    page,
  }) => {
    await mockRestore(page, "group-429", {
      path: "/ejudge/contests/1/standings",
      ...(retryAfter !== undefined && { retryAfter }),
    });
    const panel = await expectDiagnostic(
      page,
      "HTTP 429 on https://contest.solutions/hse/261/ by hse-group",
    );
    if (retryAfter === undefined) {
      await expect(panel.getByRole("button", { name: "Повторить", exact: true })).toBeEnabled();
    } else {
      await expect(
        panel.getByRole("button", { name: /^Повторить через (?:2\d|30) с$/u }),
      ).toBeDisabled();
    }
  });
}

test("the HSE group results screen shows and copies HTTP 403 under the header", async ({
  page,
}) => {
  for (const analytics of ["https://www.google-analytics.com/**", "**/vendor/gtag.js?*"]) {
    await page.route(analytics, async (route) => {
      await route.abort();
    });
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await mockRestore(page, "group-http", {
    path: "/ejudge/contests/1/standings",
  });
  const panel = await expectDiagnostic(
    page,
    "HTTP 403 on https://contest.solutions/hse/261/ by hse-group",
  );
  await expect(
    panel.getByRole("heading", { exact: true, name: "Нет доступа к ресурсу" }),
  ).toBeVisible();
  await expect(panel.locator(":scope > p")).toHaveCount(0);
  const panelBounds = await panel.boundingBox();
  const header = await page.locator("[data-site-header]").boundingBox();
  if (panelBounds === null || header === null) {
    throw new Error("Missing the results error panel or header");
  }
  expect(panelBounds.y + panelBounds.height / 2).toBeCloseTo(
    (header.y + header.height + 844) / 2,
    0,
  );
  expect(await page.evaluate(() => globalThis.document.documentElement.scrollWidth)).toBe(390);
});

for (const { failure, path, url, operation } of [
  {
    failure: "catalog-worker",
    path: "/ejudge/",
    url: "https://contest.solutions/hse/",
    operation: "hse-catalog",
  },
  {
    failure: "group-worker",
    path: "/ejudge/contests/1/standings",
    url: "https://contest.solutions/hse/261/",
    operation: "hse-group",
  },
] as const) {
  for (const kind of ["offline", "protocol"] as const) {
    test(`copies the local worker reason for ${failure} (${kind}) and recovers on retry`, async ({
      page,
    }) => {
      await mockRestore(page, failure, { path, workerErrorKind: kind });
      const detail = `Канал чтения для ${fixtureContact} закрыт · пароль=[redacted] · EJSID=[redacted] · JWT sessionToken=[redacted] · Cookie: [redacted] · Authorization: [redacted]`;
      const panel = await expectDiagnostic(page, `${kind} (${detail}) on ${url} by ${operation}`);
      const title = kind === "protocol" ? "Неожиданный ответ сервера" : "Нет связи с сервером";
      await expect(panel.getByRole("heading", { name: title })).toBeVisible();
      await expect(panel.locator(":scope > p")).toHaveCount(0);
      const retry = panel.getByRole("button", {
        name: "Повторить",
        exact: true,
      });
      const icon = retry.locator("svg");
      await expect(icon).toHaveAttribute("aria-hidden", "true");
      await expect(icon).toHaveAttribute("width", "16");
      await expect(icon).toHaveAttribute("height", "16");
      await page.evaluate(() => {
        // eslint-disable-next-line unicorn/no-unnecessary-global-this -- Playwright serializes this callback into the browser.
        const channel = new globalThis.BroadcastChannel("fixture-hse-page");
        channel.postMessage("recover");
        channel.close();
      });
      await retry.click();
      await expect(panel).toBeHidden();
    });
  }
}
