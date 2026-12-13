import { defineConfig, devices } from "@playwright/test";
import path from "node:path";
import { env } from "node:process";
import { fileURLToPath } from "node:url";

import { sitePort } from "./support/ports.ts";

const projectRoot = fileURLToPath(new URL("../../../", import.meta.url));
const isCI = (env["CI"] ?? "") !== "";
// Workers cannot resolve repo paths from the transpiled modules; hand them the checkout root.
env["CONTESTS_E2E_WEB_DIR"] = projectRoot;

/**
Live contests chain: browser → the built or dev site → the real relay Worker (`wrangler dev --local`) → Docker eJudge.
The stand is raised in `global-setup.ts` (`bun run dev:contests` for the site behind the relay, plus a static
preview of the production build for the lecture and lazy-boundary checks) and stopped in `global-teardown.ts`.
Run: `bun run test:e2e:contests` from `web/`. Ordinary `bun run test:e2e` ignores this directory.
*/
export default defineConfig({
  testDir: ".",
  outputDir: path.join(projectRoot, "test-results", "contests-live"),
  testMatch: "**/*.spec.ts",
  fullyParallel: false,
  workers: 1,
  retries: isCI ? 1 : 0,
  timeout: 120_000,
  expect: { timeout: 20_000 },
  reporter: [
    ["list"],
    [
      "html",
      { open: "never", outputFolder: path.join(projectRoot, "playwright-report", "contests-live") },
    ],
  ],
  globalSetup: "./global-setup.ts",
  globalTeardown: "./global-teardown.ts",
  use: {
    baseURL: `http://localhost:${String(sitePort)}`,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    {
      name: "chromium",
      use: {
        ...devices["Desktop Chrome"],
        channel: "chromium",
        launchOptions: { args: ["--disable-gpu"] },
      },
    },
  ],
  // Kept empty on purpose: both servers are ordinary processes the teardown must stop by PID.
  webServer: [],
});
