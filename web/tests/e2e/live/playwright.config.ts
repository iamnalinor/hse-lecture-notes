import { defineConfig, devices } from "@playwright/test";
import { env } from "node:process";

import { browsers } from "../support/browsers.ts";
import { hasMobileEmulation } from "../support/phone.ts";

const authState = (project: "DESKTOP" | "MOBILE") => {
  const storageState = env[`E2E_STORAGE_STATE_${project}`];
  return storageState === undefined ? {} : { storageState };
};

export default defineConfig({
  testDir: ".",
  outputDir: env["E2E_OUTPUT_DIR"] ?? "../../../test-results/live",
  timeout: 60_000,
  expect: { timeout: 15_000 },
  workers: 1,
  retries: 0,
  reporter: "list",
  use: {
    baseURL: env["E2E_BASE_URL"] ?? "https://hse.nalinor.dev",
    serviceWorkers: "block",
    screenshot: "only-on-failure",
    trace: "off",
  },
  projects: [
    ...browsers.flatMap(({ name, use }) => [
      {
        name: name === "chromium" ? "desktop" : `${name}-desktop`,
        testMatch: "site.spec.ts",
        use: { ...use, ...authState("DESKTOP"), viewport: { width: 1280, height: 900 } },
      },
      {
        name: name === "chromium" ? "mobile" : `${name}-mobile`,
        testMatch: "site.spec.ts",
        use: {
          ...use,
          ...devices["iPhone 13"],
          ...authState("MOBILE"),
          defaultBrowserType: use.defaultBrowserType,
          isMobile: hasMobileEmulation(name),
        },
      },
    ]),
    {
      name: "hse-public-pages",
      testMatch: "hse-pages.spec.ts",
      use: { screenshot: "off" },
    },
  ],
});
