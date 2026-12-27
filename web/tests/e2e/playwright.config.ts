import { defineConfig } from "@playwright/test";
import path from "node:path";
import { env } from "node:process";
import { fileURLToPath } from "node:url";

import { browsers } from "./support/browsers.ts";

const projectRoot = fileURLToPath(new URL("../../", import.meta.url));
const isCI = (env["CI"] ?? "") !== "";
const previewUrl = env["PLAYWRIGHT_BASE_URL"];
const isUseDevServer = (previewUrl ?? "") === "";

export default defineConfig({
  testDir: ".",
  outputDir: path.join(projectRoot, "test-results"),
  testMatch: "**/*.spec.ts",
  timeout: isUseDevServer ? 30_000 : 90_000,
  fullyParallel: false,
  workers: 1,
  retries: isCI ? 1 : 0,
  reporter: [
    ["list"],
    ["html", { open: "never", outputFolder: path.join(projectRoot, "playwright-report") }],
  ],
  use: {
    baseURL: previewUrl ?? "http://127.0.0.1:4173",
    trace: "retain-on-failure",
  },
  projects: [
    ...browsers.map((browser) => ({
      ...browser,
      testIgnore: [
        "**/live/**",
        "**/contests-live/**",
        "**/*.node.spec.ts",
        ...(isUseDevServer ? ["**/preview-*.spec.ts"] : []),
        ...(browser.name === "chromium" ? [] : ["**/*.chromium.spec.ts"]),
      ],
    })),
    { name: "node", testMatch: "**/*.node.spec.ts" },
  ],
  webServer: isUseDevServer
    ? {
        cwd: projectRoot,
        command: "bun run assets:curl && bun run dev --host 127.0.0.1 --port 4173",
        url: "http://127.0.0.1:4173",
        reuseExistingServer: !isCI,
        env: {
          VITE_CHAT_API_URL: "http://127.0.0.1:8787",
          VITE_TURNSTILE_SITE_KEY: "e2e",
          VITE_TELEGRAM_CLIENT_ID: "e2e",
        },
      }
    : [],
});
