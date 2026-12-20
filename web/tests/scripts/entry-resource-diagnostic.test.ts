import { afterEach, beforeAll, expect, it, vi } from "vitest";

import {
  BANNER_EVENT,
  type BannerControl,
  READER_WITHOUT_SCRIPT,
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
  emit({ message: "Не удалось загрузить ресурс локального запуска. HTTP 404", source: "runner" });
  expect(sink.mock.lastCall?.[0]?.textContent).toContain("HTTP 404");

  emit({ source: "runner" });
  expect(sink.mock.lastCall?.[0]).toBeNull();
});

it("keeps a page resource failure when only the local run is cleared", () => {
  const sink = attach();
  emit("Не удалось загрузить «/assets/index.css».");
  emit({ source: "runner" });
  expect(sink.mock.lastCall?.[0]?.textContent).toContain("/assets/index.css");
});

it("leaves one reload on a static lecture whose script failed", () => {
  const reader = document.createElement("p");
  reader.dataset["readerRetry"] = "";
  reader.append("Конспект доступен для чтения. Чтобы включить поиск и другие функции, ");
  const link = document.createElement("a");
  link.textContent = "обновите страницу";
  reader.append(link);
  document.body.append(reader);

  emit("Не удалось загрузить «/assets/index.js».");

  expect(document.querySelector("[data-resource-notice]")).not.toBeNull();
  expect(reader.querySelector("a")).toBeNull();
  expect(reader.textContent).toBe(READER_WITHOUT_SCRIPT);
});

it("reads the file name from Firefox's dynamic import error", () => {
  const sink = attach();
  const event = new Event("vite:preloadError");
  Object.assign(event, {
    payload: new TypeError(
      `error loading dynamically imported module: ${location.origin}/assets/page-x.js`,
    ),
  });
  globalThis.dispatchEvent(event);
  expect(sink.mock.lastCall?.[0]?.textContent).toContain("«/assets/page-x.js»");
});

it("explains WebKit's integrity failure without guessing a file name", () => {
  const sink = attach();
  const event = new Event("vite:preloadError");
  Object.assign(event, { payload: new TypeError("Cannot load script due to integrity mismatch") });
  globalThis.dispatchEvent(event);
  expect(sink.mock.lastCall?.[0]?.textContent).toContain("не прошел проверку целостности");
});
