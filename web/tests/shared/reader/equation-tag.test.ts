import { describe, expect, it } from "vitest";

import { isTagBelow, TAG_GAP } from "#web/shared/reader/equation-tag.ts";

describe("isTagBelow", () => {
  it("keeps the number on the formula's line while the centred formula leaves room for it on both sides", () => {
    // 200 px formula in 600 px: 200 px free on each side, the 40 px number fits.
    expect(isTagBelow({ container: 600, formula: 200, tag: 40 })).toBe(false);
  });

  it("moves the number below when it would touch the centred formula", () => {
    // 500 px formula in 600 px: 50 px free on the right, the number needs 40 + gap.
    expect(isTagBelow({ container: 600, formula: 500, tag: 40 })).toBe(true);
    expect(isTagBelow({ container: 600, formula: 600 - 2 * (40 + TAG_GAP), tag: 40 })).toBe(false);
  });

  it("moves the number below a formula wider than the column, which scrolls", () => {
    expect(isTagBelow({ container: 340, formula: 520, tag: 40 })).toBe(true);
  });

  it("leaves a formula without a number alone", () => {
    expect(isTagBelow({ container: 340, formula: 520, tag: 0 })).toBe(false);
  });
});
