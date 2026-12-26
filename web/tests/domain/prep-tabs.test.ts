import { describe, expect, it } from "vitest";

import { hasTabs, openTab, tabHash, tabOfHash } from "#web/domain/prep-tabs.ts";

const item = (slug: string, level = 1) => ({ id: `sec:exam1:${slug}`, level, text: slug });
const TOC = [
  item("generator"),
  item("materials"),
  item("theory"),
  item("all-definition", 2),
  item("all-proof", 2),
  item("about"),
];
const slugs = (ids: Iterable<string>) => [...ids].map((id) => id.replace("sec:exam1:", ""));

describe("tabs of a prep page", () => {
  it("are there only with theory questions", () => {
    expect(hasTabs(TOC, "exam1")).toBe(true);
    expect(hasTabs([item("generator"), item("about")], "exam1")).toBe(false);
  });

  it("do not split an archived page whose theory section holds a text of its own", () => {
    const toc = [item("about"), item("theory"), item("th-defs", 2), item("generator")];
    expect(hasTabs(toc, "exam1")).toBe(false);
    expect(tabOfHash(toc, "exam1", "#sec:exam1:th-defs")).toBe("variants");
  });

  it("open by the address: a link to a section opens the tab it is in", () => {
    const tab = (slug: string) => tabOfHash(TOC, "exam1", `#sec:exam1:${slug}`);
    expect(["theory", "all-proof", "generator", "about"].map((slug) => tab(slug))).toStrictEqual([
      "theory",
      "theory",
      "variants",
      "variants",
    ]);
    expect(tabOfHash(TOC, "exam1", "")).toBe("variants");
    expect(tabOfHash(TOC, "exam1", tabHash("theory", "exam1"))).toBe("theory");
    expect(tabOfHash(TOC, "exam1", tabHash("variants", "exam1"))).toBe("variants");
  });

  it("hide the sections of the other tab", () => {
    const theory = openTab(TOC, "exam1", "theory");
    expect(slugs(theory.toc.map(({ id }) => id))).toStrictEqual(["all-definition", "all-proof"]);
    expect(theory.toc.map(({ level }) => level)).toStrictEqual([1, 1]);
    expect(slugs(theory.view.hidden)).toStrictEqual(["generator", "materials", "about"]);
    const variants = openTab(TOC, "exam1", "variants");
    expect(slugs(variants.toc.map(({ id }) => id))).toStrictEqual(["materials", "about"]);
    expect(slugs(variants.view.hidden)).toStrictEqual(["theory", "all-definition", "all-proof"]);
  });
});
