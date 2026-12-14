import { describe, expect, it } from "vitest";

import { hseAdapterEntry } from "#web/features/contests/app.ts";
import { createHseAdapter } from "#web/features/contests/hse-adapter/hse-adapter.ts";

const standOrigin = "https://lvh.me:18081";
const standInstance = { origin: standOrigin, entryPath: "/cgi-bin/new-client" };

describe("the contests app's adapter entry", () => {
  it("without a stand origin keeps the adapter exactly as before", () => {
    const hse = createHseAdapter();
    expect(hseAdapterEntry(hse, undefined)).toBe(hse);
    expect(hseAdapterEntry(hse, "")).toBe(hse);
  });

  it("on the stand drops the strict catalog and keeps the graceful paths", () => {
    const hse = createHseAdapter({ testOrigin: standOrigin });
    const entry = hseAdapterEntry(hse, standOrigin);
    expect("catalog" in entry).toBe(false);
    expect(entry.matches(standInstance)).toBe(true);
    expect(entry.id).toBe("hse");
    expect(typeof entry.decorate).toBe("function");
  });
});
