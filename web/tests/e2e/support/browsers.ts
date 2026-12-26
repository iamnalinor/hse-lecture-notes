import { devices } from "@playwright/test";

/** Shared by the fixture suite, preview checks and the Docker stand. */
export const browsers = [
  {
    name: "chromium",
    use: {
      ...devices["Desktop Chrome"],
      channel: "chromium",
      launchOptions: { args: ["--disable-gpu"] },
    },
  },
  { name: "webkit", use: { ...devices["Desktop Safari"] } },
  { name: "firefox", use: { ...devices["Desktop Firefox"] } },
];
