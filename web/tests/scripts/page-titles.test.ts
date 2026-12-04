import { describe, expect, it } from "vitest";

import type { SitePage } from "../../src/domain/seo.ts";

import { parseRenames, redirectMoves } from "../../scripts/moves.ts";
import { coursePages, movedRoutes, routeOfSource } from "../../scripts/site-pages.ts";
import { COURSES } from "../../src/domain/courses.ts";
import { CatalogSchema } from "../../src/domain/schemas.ts";

const course = COURSES.find(({ id }) => id === "calculus");
if (course === undefined) {
  throw new Error("calculus is a course");
}
const dates = new Map();

describe("lecture page shells", () => {
  it("title the tab and the search result with the topic alone; the name keeps the course and the number", () => {
    const catalog = CatalogSchema.parse({
      lectures: {
        calculus: [
          {
            date: "2026-11-27",
            lecture: 12,
            title: "Правила дифференцирования, дифференциал. Односторонние производные",
            week_id: "12_nov27_differentiation_rules_lagrange",
          },
        ],
      },
      preps: {},
    });
    const [, lecture] = coursePages(course, {
      catalog,
      contents: new Map(),
      dates,
    });

    expect(lecture).toMatchObject({
      name: "Математический анализ, лекция 12: Правила дифференцирования, дифференциал. Односторонние производные",
      searchTitle: "Правила дифференцирования, дифференциал. Односторонние производные",
      keywords: [
        "Матан",
        "лекция 12",
        "Правила дифференцирования, дифференциал",
        "Математический анализ",
      ],
    });
  });
});

describe("page keywords", () => {
  it("cut a long first sentence of the topic at a comma", () => {
    const catalog = CatalogSchema.parse({
      lectures: {
        calculus: [
          {
            date: "2026-11-27",
            lecture: 12,
            title:
              "Свойства умножения, транспонирование, элементарные преобразования, метод Гаусса",
            week_id: "12_nov27_x",
          },
        ],
      },
      preps: {},
    });
    const [, lecture] = coursePages(course, { catalog, contents: new Map(), dates });

    expect(lecture?.keywords).toContain("Свойства умножения, транспонирование");
  });

  it("name the preparation and the course", () => {
    const catalog = CatalogSchema.parse({
      lectures: {},
      preps: { calculus: [{ id: "kr1", title: "Подготовка к КР-1: матанализ" }] },
    });
    const [, prep] = coursePages(course, { catalog, contents: new Map(), dates });

    expect(prep?.keywords).toEqual([
      "Математический анализ",
      "Матан",
      "подготовка к КР-1",
      "задачи",
    ]);
  });
});

describe("moved routes", () => {
  it("derives a page route from the path of its Markdown source", () => {
    expect(routeOfSource("notes/algebra/01_sep03_matrices.md")).toBe("algebra/01_sep03_matrices");
    expect(routeOfSource("prep/calculus/kr1.md")).toBe("calculus/kr1");
    expect(routeOfSource("theory/algebra.md")).toBe("algebra/theory");
    expect(routeOfSource("program/algebra.md")).toBe("algebra/program");
    expect(routeOfSource("legal/popatkus.md")).toBe("legal/popatkus");
  });

  it("lead every old address to the current one through chains, and leave reused or dead names alone", () => {
    const hops = new Map([
      ["notes/discrete/09_nov06_sets.md", "notes/discrete/12_nov27_sets.md"],
      ["notes/discrete/12_nov27_sets.md", "notes/discrete/13_dec04_sets.md"],
      ["prep/calculus/quiz-limits.md", "prep/calculus/quiz_limits.md"],
      ["notes/gone/01_a.md", "notes/gone/01_b.md"],
      ["notes/back/02_old.md", "notes/back/02_moved.md"],
      ["notes/loop/03_a.md", "notes/loop/03_b.md"],
      ["notes/loop/03_b.md", "notes/loop/03_a.md"],
    ]);
    const current = new Map([
      ["notes/discrete/13_dec04_sets.md", "discrete/13_dec04_sets"],
      ["prep/calculus/quiz_limits.md", "calculus/quiz_limits"],
      ["notes/back/02_old.md", "back/02_old"],
    ]);

    expect(movedRoutes(hops, current)).toEqual([
      ["calculus/quiz-limits", "calculus/quiz_limits"],
      ["discrete/09_nov06_sets", "discrete/13_dec04_sets"],
      ["discrete/12_nov27_sets", "discrete/13_dec04_sets"],
    ]);
  });

  it("read renames from the git log and add them to the hand-written moves without doubles", () => {
    const log = [
      "R100\tnotes/algebra/03_sep16_permutations.md\tnotes/algebra/03_sep16_permutations_determinant.md",
      "R094\tprep/calculus/quiz-limits.md\tprep/calculus/quiz_limits.md",
      "M100\tnotes/algebra/01_sep03_matrices.md",
      "",
    ].join("\n");
    const pages = [
      {
        crumbs: [],
        description: "Квиз",
        image: "site",
        name: "Подготовка к квизу 5",
        pdf: undefined,
        route: "calculus/quiz_limits",
        source: "prep/calculus/quiz_limits.md",
      },
      {
        crumbs: [],
        description: "Лекция",
        image: "site",
        name: "Алгебра, лекция 3",
        pdf: undefined,
        route: "algebra/03_sep16_permutations_determinant",
        source: "notes/algebra/03_sep16_permutations_determinant.md",
      },
    ] satisfies SitePage[];

    const from = redirectMoves(parseRenames(log), pages).map(({ from }) => from);

    // The hand-written quiz move keeps its anchor replacement; the one from git is a double.
    expect(from.filter((route) => route.startsWith("calculus/quiz"))).toEqual([
      "calculus/quiz-o-symbols",
      "calculus/quiz-limits",
    ]);
    expect(from).toContain("algebra/03_sep16_permutations");
    expect(from).toContain("algebra/glossary");
    expect(from).toHaveLength(11);
  });
});
