import { afterEach, beforeAll, expect, it, vi } from "vitest";

import {
  BANNER_EVENT,
  type BannerControl,
  REFRESH_LABEL,
  RELOAD_MESSAGE,
  RESOURCE_EVENT,
  type ResourceDetail,
} from "#web/shared/offline/banner-content.ts";

const emit = (detail: ResourceDetail) => {
  globalThis.dispatchEvent(new CustomEvent(RESOURCE_EVENT, { detail }));
};

const attach = () => {
  const sink = vi.fn<BannerControl["sink"]>();
  globalThis.dispatchEvent(
    new CustomEvent<BannerControl>(BANNER_EVENT, { detail: { hasLoadError: false, sink } }),
  );
  return sink;
};

const detach = () => {
  globalThis.dispatchEvent(new CustomEvent(BANNER_EVENT));
};

const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);

beforeAll(async () => {
  await import("../../scripts/entry-resource-diagnostic.ts");
});

afterEach(() => {
  emit(undefined);
  detach();
  document.body.replaceChildren();
});

it("clears a failed local run when leaving the workspace", () => {
  const sink = attach();
  emit({ message: "Failed to load local runner asset. HTTP 404", source: "runner" });
  expect(sink.mock.lastCall?.[0]?.details?.textContent).toContain("HTTP 404");

  emit({ source: "runner" });
  expect(sink.mock.lastCall?.[0]).toBeNull();
});

it("keeps a page resource failure when only the local run is cleared", () => {
  const sink = attach();
  emit("Failed to load «/assets/index.css».");
  emit({ source: "runner" });
  expect(sink.mock.lastCall?.[0]).toEqual({});
});

it("offers one reload on a page whose script failed, and leaves the reason to the console", () => {
  emit("Failed to load «/assets/index.js».");

  const notice = document.querySelector("[data-resource-notice]");
  expect(notice).toHaveTextContent(`${RELOAD_MESSAGE}${REFRESH_LABEL}`, {
    normalizeWhitespace: false,
  });
  expect(notice?.querySelector("details")).toBeNull();
  expect(consoleError).toHaveBeenLastCalledWith("Failed to load «/assets/index.js».");
});

const failImport = (message: string) => {
  const event = new Event("vite:preloadError");
  Object.assign(event, { payload: new TypeError(message) });
  globalThis.dispatchEvent(event);
};

it("reads the file name from Firefox's dynamic import error", () => {
  failImport(`error loading dynamically imported module: ${location.origin}/assets/page-x.js`);
  expect(consoleError).toHaveBeenLastCalledWith(expect.stringContaining("«/assets/page-x.js»"));
});

it("explains WebKit's integrity failure without guessing a file name", () => {
  failImport("Cannot load script due to integrity mismatch");
  expect(consoleError).toHaveBeenLastCalledWith(
    expect.stringContaining("Dynamic module integrity check failed"),
  );
});
