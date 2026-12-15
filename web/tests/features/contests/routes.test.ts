import { CONTEST_ROUTE_PATTERNS } from "@iamnalinor/better-judge/ui";
import { describe, expect, it } from "vitest";

import { contestScreens } from "#web/features/contests/routes.ts";

describe("the section's routes", () => {
  it("are Better Judge's own patterns, and the rest is not found", () => {
    const declared = contestScreens().map((route) =>
      route.index === true ? "" : (route.path ?? ""),
    );
    const own = Object.values(CONTEST_ROUTE_PATTERNS);
    expect(declared.toSorted((a, b) => a.localeCompare(b))).toEqual(
      [...own, "*"].toSorted((a, b) => a.localeCompare(b)),
    );
  });
});
