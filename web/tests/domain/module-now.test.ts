import { expect, it } from "vitest";

import { moduleNow } from "#web/domain/module-now.ts";

const SPANS = [
  { from: "2027-01-09", module: 3, study_to: "2027-03-24", to: "2027-03-31", weeks: 10 },
  { from: "2026-11-01", module: 2, study_to: "2026-12-20", to: "2026-12-30", weeks: 7 },
];

it.each([
  ["2026-08-20", 2, false],
  ["2026-11-01", 2, true],
  ["2026-12-30", 2, true],
  ["2027-01-05", 2, false],
  ["2027-01-09", 3, true],
  ["2027-08-01", 3, false],
])("on %s the site is in module %i, under way: %s", (today, module, isUnderWay) => {
  const now = moduleNow(SPANS, today);
  expect([now?.span.module, now?.isUnderWay]).toEqual([module, isUnderWay]);
});

it("knows no module without the dates of the plan", () => {
  expect(moduleNow([], "2026-11-01")).toBeUndefined();
});
