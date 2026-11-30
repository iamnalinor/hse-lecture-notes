import { createMemoryRouter } from "react-router";
import { expect, it, vi } from "vitest";

import { mountWhenReady } from "#web/app/mount.ts";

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
