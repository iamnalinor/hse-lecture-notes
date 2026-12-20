/* eslint-disable security/detect-non-literal-fs-filename -- reads the stand's own config and logs under .cache/ */
import { expect, test } from "@playwright/test";
import { cpSync, existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createConnection } from "node:net";
import path from "node:path";

import { mockSiteData } from "../support/site-data.ts";
import { ejudgePort, limitsRelayPort, limitsSitePort, limitsSiteUrl } from "./support/ports.ts";
import {
  backendDir,
  isHttpOk,
  processLogsDir,
  spawnDetached,
  stopTree,
  waitUntil,
  webDir,
} from "./support/processes.ts";
import { seedUser } from "./support/seed.ts";

/**
The stand's relay raises the limits (one screen opens about as many connections as the production
per-browser budget), so this scenario runs its own relay with the production `wrangler.jsonc` values
and its own site pointing at it. One allowance is shared by every connection below: the browser
cookie the site obtained, so the per-browser counter counts the raw sockets and the page together.
*/
const relayLog = path.join(processLogsDir, "limits-relay.log");
const persistDir = path.join(processLogsDir, "limits-relay-state");
const spawned: { relay?: number; site?: number } = {};
// The Playwright workers have no PATH: run the local CLIs through their JS entries and this process's runtime.
const runtime = process.execPath;
const wranglerBin = path.join(backendDir, "node_modules", "wrangler", "bin", "wrangler.js");
const viteBin = path.join(webDir, "node_modules", "vite", "bin", "vite.js");
/** The stand relay's initialized local D1, cloned so both relays never share one SQLite file. */
const standState = path.join(backendDir, ".wrangler", "state");
/**
Vite keeps one dev server per project by a lock under `cacheDir`; the stand site holds it for the whole
run, so the limits site re-reads the project config with its own cache directory.
*/
const limitsViteConfig = (): string => {
  const configPath = path.join(processLogsDir, "vite.limits-config.mts");
  writeFileSync(
    configPath,
    `import { defineConfig, mergeConfig } from "vite";
import base from ${JSON.stringify(path.join(webDir, "vite.config.ts"))};
const resolved = typeof base === "function" ? await base({ command: "serve", mode: "development" }) : base;
export default mergeConfig(resolved, defineConfig({ cacheDir: ${JSON.stringify(path.join(processLogsDir, "vite-cache-limits"))} }));
`,
  );
  return configPath;
};

const relayLimitPerBrowser = (): number => {
  const config = readFileSync(path.join(backendDir, "wrangler.jsonc"), "utf8");
  const section = /"RELAY_RATE_LIMIT_PER_BROWSER"[\s\S]*?"limit":\s*(\d+)/u.exec(config);
  const limit = section?.[1];
  if (limit === undefined) {
    throw new Error("wrangler.jsonc has no RELAY_RATE_LIMIT_PER_BROWSER limit");
  }
  return Number(limit);
};

test.beforeAll(async () => {
  // Spawning two Workers, wrangler's bundle and two dev servers takes longer than the default hook budget.
  test.setTimeout(300_000);
  const arePortsBusy =
    (await isHttpOk(`http://localhost:${String(limitsRelayPort)}/v1/health`)) ||
    (await isHttpOk(limitsSiteUrl));
  if (arePortsBusy) {
    throw new Error(
      "the ports for the limits scenario are taken; pass STAND_LIMITS_API_PORT / STAND_LIMITS_SITE_PORT",
    );
  }
  rmSync(persistDir, { recursive: true, force: true });
  // Clone the stand relay's initialized local D1 so the scenario never races it on the same SQLite
  // file and needs no migrations: the stand's `init-db` has already applied them.
  if (!existsSync(standState)) {
    throw new Error("the stand relay state is missing; raise the stand first (global-setup does)");
  }
  cpSync(standState, persistDir, { recursive: true });
  const vars = [
    "--var",
    `ALLOWED_ORIGINS:${limitsSiteUrl}`,
    "--var",
    `EJUDGE_RELAY_TARGETS:lvh.me:${String(ejudgePort)}`,
    "--var",
    "TURNSTILE_SECRET_KEY:1x0000000000000000000000000000000AA",
    "--var",
    "TURNSTILE_EXPECTED_HOSTNAMES:localhost,127.0.0.1,example.com",
    "--var",
    "ALLOWANCE_JWT_SECRET:stand-allowance-secret-not-for-production",
    "--var",
    "BROWSER_TOKEN_SECRET:stand-browser-secret-not-for-production",
    "--var",
    "OPENAI_API_KEY:stand-unused",
    "--var",
    "TELEGRAM_CLIENT_ID:1",
  ];
  spawned.relay = spawnDetached({
    args: [
      wranglerBin,
      "dev",
      "--local",
      "--infer-origin-from-routes=false",
      "--port",
      String(limitsRelayPort),
      "--persist-to",
      persistDir,
      ...vars,
    ],
    command: runtime,
    cwd: backendDir,
    log: "limits-relay",
  });
  spawned.site = spawnDetached({
    args: [
      viteBin,
      "--config",
      limitsViteConfig(),
      "--host",
      "localhost",
      "--port",
      String(limitsSitePort),
      "--strictPort",
    ],
    command: runtime,
    cwd: webDir,
    log: "limits-site",
    vars: {
      VITE_CHAT_API_URL: `http://localhost:${String(limitsRelayPort)}`,
      VITE_CONTESTS_EJUDGE_ORIGIN: `http://lvh.me:${String(ejudgePort)}`,
      VITE_TELEGRAM_CLIENT_ID: "1",
      VITE_TURNSTILE_SITE_KEY: "1x00000000000000000000AA",
    },
  });
  await waitUntil(
    "the limits relay",
    async () => await isHttpOk(`http://localhost:${String(limitsRelayPort)}/v1/health`),
    120,
  );
  await waitUntil("the limits site", async () => await isHttpOk(limitsSiteUrl), 120);
});

test.afterAll(() => {
  if (spawned.relay !== undefined) {
    stopTree(spawned.relay);
  }
  if (spawned.site !== undefined) {
    stopTree(spawned.site);
  }
});

/**
One raw relay upgrade from Node with the page's allowance cookie. The upgrade alone is what the
relay counts, so closing the socket right after the status line is enough.
*/
const wasUpgraded = (cookie: string): Promise<boolean> =>
  new Promise((resolve) => {
    const socket = createConnection({ host: "127.0.0.1", port: limitsRelayPort });
    let isSettled = false;
    const finish = (isUpgraded: boolean): void => {
      if (isSettled) {
        return;
      }
      isSettled = true;
      socket.destroy();
      resolve(isUpgraded);
    };
    socket.setTimeout(5000);
    socket.on("timeout", () => {
      finish(false);
    });
    socket.on("error", () => {
      finish(false);
    });
    socket.on("connect", () => {
      socket.write(
        [
          `GET /v1/ejudge/ws/lvh.me:${String(ejudgePort)} HTTP/1.1`,
          `Host: localhost:${String(limitsRelayPort)}`,
          "Upgrade: websocket",
          "Connection: Upgrade",
          "Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==",
          "Sec-WebSocket-Version: 13",
          `Origin: ${limitsSiteUrl}`,
          `Cookie: ${cookie}`,
          "\r\n",
        ].join("\r\n"),
      );
    });
    socket.on("data", (chunk: Buffer) => {
      finish(chunk.toString("latin1").startsWith("HTTP/1.1 101"));
    });
  });

test("exhausting the per-browser relay budget surfaces a concrete refusal in the interface", async ({
  page,
}) => {
  test.setTimeout(240_000);
  const limit = relayLimitPerBrowser();
  const user = seedUser("bj-alice");

  // The sign-in opens the page's first relay connection and mints the allowance cookie.
  // The site's own catalog data stays a fixture; only the contests requests hit the live chain.
  await mockSiteData(page);
  await page.goto(`${limitsSiteUrl}/ejudge/`);
  await page.locator('input[name="username"]').fill(user.login);
  await page.locator('input[name="password"]').fill(user.password);
  await page.getByRole("button", { name: "Войти", exact: true }).click();
  await expect(page.getByText("BJ Full", { exact: true })).toBeVisible({ timeout: 60_000 });

  // Raw sockets with the page's cookie spend the same per-browser budget.
  // The allowance cookie is scoped to the relay path, so the URL filter would miss it.
  const cookie = (await page.context().cookies())
    .filter((item) => item.name === "hse_allowance")
    .map((item) => `${item.name}=${item.value}`)
    .join("; ");
  expect(cookie).toContain("hse_allowance=");

  // Miniflare's local rate limiter resets on wall-clock 60 s minute boundaries: if too little time
  // remains in the current bucket, wait for the next one so the reload stays in the exhausted bucket.
  const msIntoWindow = Date.now() % 60_000;
  if (msIntoWindow > 45_000) {
    await new Promise<void>((resolve) => {
      setTimeout(resolve, 60_000 - msIntoWindow + 200);
    });
  }

  let openCount = 0;
  let isRefused = false;
  for (let tried = 0; !isRefused && tried < limit + 5; tried += 1) {
    if (await wasUpgraded(cookie)) {
      openCount += 1;
      continue;
    }
    isRefused = true;
  }
  expect(isRefused, "the budget refused a connection").toBe(true);
  expect(openCount, "connections passed before the refusal").toBeGreaterThan(0);
  await expect
    .poll(() => readFileSync(relayLog, "utf8").includes("ejudge_relay_refused"), {
      timeout: 30_000,
    })
    .toBe(true);

  // A full load restores the saved session: its first connection is refused, and the section shows
  // the concrete technical reason instead of a generic message (and never the allowance itself).
  await page.reload();
  await expect(page.getByText("Не удалось восстановить вход")).toBeVisible({ timeout: 60_000 });
  const text = await page.locator("main").innerText();
  expect(text).toMatch(/curl_\d+|HTTP \d+/u);
  const allowanceValue = cookie.split("=", 2)[1] ?? "";
  expect(allowanceValue.length).toBeGreaterThan(0);
  expect(text.includes(allowanceValue.slice(0, 16)), "the allowance must stay out of the UI").toBe(
    false,
  );
});

/* eslint-enable security/detect-non-literal-fs-filename -- end of the stand file reads */
