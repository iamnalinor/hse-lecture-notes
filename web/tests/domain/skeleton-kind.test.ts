import { describe, expect, it } from "vitest";

import { skeletonKind } from "#web/domain/skeleton-kind.ts";

describe("skeletonKind", () => {
  it.each([
    ["/", "home"],
    ["/algebra/", "course"],
    ["/aiya", "course"],
    ["/programs/", "list"],
    ["/legal/", "list"],
    ["/programs/algebra/", "page"],
    ["/grades/", "list"],
    ["/grades/calculator/", "list"],
    ["/grades/calculator/algebra/", "page"],
    ["/legal/transfer/", "document"],
    ["/algebra/theory/", "document"],
    ["/algebra/kr1/", "prep"],
    ["/calculus/quiz_limits/", "document"],
    ["/algebra/15-mappings/", "lecture"],
    ["/extra/aiya/01-seminar/", "lecture"],
  ])("picks the layout of %s", (pathname, expected) => {
    expect(skeletonKind(pathname)).toBe(expected);
  });
});
