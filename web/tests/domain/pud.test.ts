import { describe, expect, it } from "vitest";

import { planLink, PudIndexSchema } from "#web/domain/pud.ts";

describe("pud", () => {
  it("links a row of the study plan to its syllabus, the seminar to the list", () => {
    const index = PudIndexSchema.parse(
      [
        ["algebra", undefined],
        ["nis-web", "nis"],
      ].map(([id, group]) => ({
        credits: 3,
        group,
        hasGrading: true,
        id,
        modules: [1, 4],
        status: "обязательный",
        title: id,
      })),
    );
    expect(planLink(index, "algebra")).toBe("/programs/algebra/");
    expect(planLink(index, "nis")).toBe("/programs/#nis");
    expect(planLink(index, "aiya")).toBeUndefined();
    expect(planLink([], "nis")).toBeUndefined();
  });
});
