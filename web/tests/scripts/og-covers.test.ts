import { describe, expect, it } from "vitest";

import type { CourseId } from "../../src/domain/courses.ts";

import { commonCovers, type CourseContents } from "../../scripts/og/common.ts";

const offers = (
  contents: Partial<Record<CourseId, CourseContents>>,
): Map<string, string | undefined> => {
  const byCourse = new Map(Object.entries(contents) as [CourseId, CourseContents][]);
  const covers = commonCovers(byCourse, new URL("file:///dist/"));
  return new Map(covers.map(({ card, output }) => [output.pathname, card.offer]));
};

describe("cover offer line", () => {
  it("lists what each course has, one prep in the singular and several in the plural", () => {
    const covers = offers({
      algebra: { docs: ["theory", "program"], preps: ["kr1", "exam1"] },
      calculus: {
        docs: ["theory", "program"],
        preps: ["kr1", "kr2", "colloq1", "quiz_limits", "quiz_o_symbols"],
      },
    });
    expect(covers.get("/dist/og/algebra.png")).toBe("Теория · ПУД · подготовка к КР и экзамену");
    expect(covers.get("/dist/og/calculus.png")).toBe(
      "Теория · ПУД · подготовка к КР, коллоквиуму и квизам",
    );
    expect(covers.get("/dist/og/aiya.png")).toBeUndefined();
  });

  it("speaks of all courses on the site cover, always in the plural", () => {
    const covers = offers({
      algebra: { docs: ["program"], preps: ["exam1"] },
      discrete: { docs: ["theory"], preps: ["kr1"] },
    });
    expect(covers.get("/dist/og/site.png")).toBe("Теория · ПУД · подготовка к КР и экзаменам");
  });
});
