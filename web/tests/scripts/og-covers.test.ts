import { describe, expect, it } from "vitest";

import { commonCovers } from "../../scripts/og/common.ts";
import { COURSES } from "../../src/domain/courses.ts";

describe("common OG covers", () => {
  it("builds the site cover and one cover per course without footers", () => {
    const covers = commonCovers(new URL("file:///dist/"));
    expect(covers).toHaveLength(COURSES.length + 1);

    const byPath = new Map(covers.map(({ card, output }) => [output.pathname, card]));
    expect(byPath.get("/dist/og/site.png")).toMatchObject({
      brandNote: "1 курс 2026/27",
      title: "Конспекты лекций",
    });
    for (const course of COURSES) {
      expect(byPath.get(`/dist/og/${course.id}.png`)).toMatchObject({
        note: `Лектор — ${course.lecturer}`,
        symbol: course.symbol,
        title: course.name,
      });
    }
  });
});
