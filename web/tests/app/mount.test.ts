import { createMemoryRouter } from "react-router";
import { expect, it, vi } from "vitest";

import { MAX_WAIT_MS, mountWhenReady } from "#web/app/mount.ts";

it("mounts only after the router has loaded the entry page's data", async () => {
  const { promise: data, resolve } = Promise.withResolvers<null>();
  const router = createMemoryRouter([{ loader: async () => await data, path: "/" }]);
  const mount = vi.fn();

  mountWhenReady(router, mount);
  await Promise.resolve();
  expect(mount).not.toHaveBeenCalled();

  resolve(null);
  await vi.waitFor(() => {
    expect(mount).toHaveBeenCalledTimes(1);
  });
});

it("mounts at once when the router is already initialized", () => {
  const router = createMemoryRouter([{ element: null, path: "/" }]);
  const mount = vi.fn();
  mountWhenReady(router, mount);
  expect(mount).toHaveBeenCalledTimes(1);
});

it.each([false, true])(
  "waits for slow data when the page is prerendered: %s",
  async (hasServerContent) => {
    vi.useFakeTimers();
    try {
      const { promise: data, resolve } = Promise.withResolvers<null>();
      const router = createMemoryRouter([{ loader: async () => await data, path: "/" }]);
      const mount = vi.fn();

      mountWhenReady(router, mount, hasServerContent);
      await vi.advanceTimersByTimeAsync(MAX_WAIT_MS - 1);
      expect(mount).not.toHaveBeenCalled();
      // The header and its chat button come with the skeleton: a click works while the page loads.
      await vi.advanceTimersByTimeAsync(1);
      expect(mount).toHaveBeenCalledTimes(hasServerContent ? 0 : 1);

      resolve(null);
      await vi.runAllTimersAsync();
      expect(mount).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  },
);
