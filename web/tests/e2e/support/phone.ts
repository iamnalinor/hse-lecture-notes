import type { PlaywrightWorkerArgs, ViewportSize } from "@playwright/test";

/** Playwright's Firefox has touch but no mobile emulation: a context with `isMobile` does not open. */
export const hasMobileEmulation = (browserName: string): boolean => browserName !== "firefox";

/** Options of a touch phone for `test.use` in every browser. */
export const phone = (viewport: ViewportSize) => ({
  hasTouch: true,
  isMobile: async (
    { browserName }: Pick<PlaywrightWorkerArgs, "browserName">,
    use: (isMobile: boolean) => Promise<void>,
  ) => {
    await use(hasMobileEmulation(browserName));
  },
  viewport,
});
