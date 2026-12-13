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

  it("hides the full footer on the site cover only", () => {
    const covers = commonCovers(new Map(), new URL("file:///dist/"));
    const site = covers.find(({ output }) => output.pathname === "/dist/og/site.png");
    expect(site?.card).toMatchObject({ hideFooter: true });
    expect(site?.card.offer).toBeUndefined();
    expect(covers.filter(({ card }) => card.hideFooter === true)).toEqual([site]);
  });
});
