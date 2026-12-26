import type { PlaywrightWorkerOptions, ViewportSize } from "@playwright/test";

/** Playwright's Firefox has touch but no mobile emulation: a context with `isMobile` does not open. */
export const hasMobileEmulation = (browserName: string): boolean => browserName !== "firefox";

/** Options of a touch phone for `test.use` in every browser. */
export const phone = (viewport: ViewportSize) => ({
  hasTouch: true,
  isMobile: async (
    { browserName }: Pick<PlaywrightWorkerOptions, "browserName">,
    provide: (isMobile: boolean) => Promise<void>,
  ) => {
    await provide(hasMobileEmulation(browserName));
  },
  viewport,
});
