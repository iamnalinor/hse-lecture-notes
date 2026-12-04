import { describe, expect, it } from "vitest";

import type { SitePage } from "../../src/domain/seo.ts";

import { parseRenames, redirectMoves } from "../../scripts/moves.ts";
import { coursePages, movedRoutes, routeOfSource, withOrigins } from "../../scripts/site-pages.ts";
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

  it("name the preparation and the course, a quiz also its topic", () => {
    const catalog = CatalogSchema.parse({
      lectures: {},
      preps: {
        calculus: [
          { id: "kr1", title: "Подготовка к КР-1: матанализ" },
          {
            id: "quiz_o_symbols",
            quiz_number: 4,
            quiz_topic: "О-символика",
            title: "Подготовка к квизу 4: О-символика",
          },
        ],
      },
    });
    const [, prep, quiz] = coursePages(course, { catalog, contents: new Map(), dates });

    expect(prep?.keywords).toEqual([
      "Математический анализ",
      "Матан",
      "подготовка к КР-1",
      "задачи",
    ]);
    expect(quiz?.keywords).toEqual([
      "Математический анализ",
      "Матан",
      "подготовка к квизу 4",
      "о-символика",
      "задачи",
    ]);
  });

  it("date the course page from its pages: created with the oldest, modified with the newest", () => {
    const catalog = CatalogSchema.parse({
      lectures: {},
      preps: {
        calculus: [
          { id: "kr1", title: "Подготовка к КР-1: матанализ" },
          { id: "kr2", title: "Подготовка к КР-2: матанализ" },
        ],
      },
    });
    const [hub] = coursePages(course, {
      catalog,
      contents: new Map(),
      dates: new Map([
        [
          "prep/calculus/kr1.md",
          { created: "2026-10-01T10:00:00+03:00", modified: "2026-11-20T10:00:00+03:00" },
        ],
        [
          "prep/calculus/kr2.md",
          { created: "2026-10-15T10:00:00+03:00", modified: "2026-11-28T10:00:00+03:00" },
        ],
      ]),
    });

    expect(hub).toMatchObject({
      created: "2026-10-01T10:00:00+03:00",
      modified: "2026-11-28T10:00:00+03:00",
    });
    // Without dates from git the course page has no creation date either.
    const [undated] = coursePages(course, { catalog, contents: new Map(), dates });
    expect(undated?.created).toBeUndefined();
  });
});

describe("dates of renamed sources", () => {
  it("take the first commit of the earliest name, through a chain of renames", () => {
    const dates = new Map([
      [
        "notes/d/c.md",
        { created: "2026-11-30T10:00:00+03:00", modified: "2026-12-04T10:00:00+03:00" },
      ],
      [
        "notes/d/a.md",
        { created: "2026-10-05T10:00:00+03:00", modified: "2026-10-05T10:00:00+03:00" },
      ],
      [
        "notes/x/a.md",
        { created: "2026-10-01T10:00:00+03:00", modified: "2026-10-01T10:00:00+03:00" },
      ],
    ]);
    const hops = new Map([
      ["notes/d/a.md", "notes/d/b.md"],
      ["notes/d/b.md", "notes/d/c.md"],
      ["notes/loop/p.md", "notes/loop/q.md"],
      ["notes/loop/q.md", "notes/loop/p.md"],
    ]);

    const dated = withOrigins(dates, hops);

    expect(dated.get("notes/d/c.md")).toEqual({
      created: "2026-10-05T10:00:00+03:00",
      modified: "2026-12-04T10:00:00+03:00",
    });
    // Nobody renamed a source into this one: its own first commit stays.
    expect(dated.get("notes/x/a.md")).toEqual(dates.get("notes/x/a.md"));
    expect(dated.has("notes/d/b.md")).toBe(false);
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
    // A route leads to one page only: the hand-written quiz move, not its double from git.
    expect(new Set(from).size).toBe(from.length);
  });

  it("keep the newest target when one old name was renamed twice", () => {
    // `git log` lists the newest commit first.
    const log = [
      "R090\tnotes/d/old.md\tnotes/d/second.md",
      "R100\tnotes/d/old.md\tnotes/d/first.md",
    ].join("\n");

    expect(parseRenames(log).get("notes/d/old.md")).toBe("notes/d/second.md");
  });

  it("leave the route to the live page when a hand-written move claims it too", () => {
    const pages = [
      {
        crumbs: [],
        description: "Страница",
        image: "site",
        name: "Registry",
        pdf: undefined,
        route: "algebra/registry",
        source: "prep/algebra/registry.md",
      },
    ] satisfies SitePage[];

    expect(redirectMoves(new Map(), pages).map(({ from }) => from)).not.toContain(
      "algebra/registry",
    );
  });

  it("refuse a route of an unexpected form instead of writing outside the page folders", () => {
    const log = "R100\tnotes/algebra/%2e%2e.md\tnotes/algebra/01_x.md";
    const pages = [
      {
        crumbs: [],
        description: "Лекция",
        image: "site",
        name: "Алгебра, лекция 1",
        pdf: undefined,
        route: "algebra/01_x",
        source: "notes/algebra/01_x.md",
      },
    ] satisfies SitePage[];

    expect(() => redirectMoves(parseRenames(log), pages)).toThrow(/unexpected form/u);
  });
});
