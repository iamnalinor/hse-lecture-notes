import { describe, expect, it } from "vitest";

import { coursePages, documentSections } from "../../scripts/site-pages.ts";
import { findCourse } from "../../src/domain/courses.ts";
import { PudIndexSchema } from "../../src/domain/pud.ts";
import { CatalogSchema } from "../../src/domain/schemas.ts";

const course = findCourse("calculus");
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
});

describe("PDF links of the pages", () => {
  it("skip a preparation that has no PDF", () => {
    const catalog = CatalogSchema.parse({
      lectures: {},
      preps: {
        calculus: [
          { id: "kr1", title: "Подготовка к КР-1" },
          { id: "exam1", pdf: false, title: "Подготовка к экзамену 1" },
        ],
      },
    });
    const [, kr, exam] = coursePages(course, { catalog, contents: new Map(), dates });
    expect(kr?.pdf).toBe("pdf/calculus_kr1.pdf");
    expect(exam).toBeDefined();
    expect(exam?.pdf).toBeUndefined();
  });
});

describe("dates of the pages", () => {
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
    const known = new Map([
      [
        "prep/calculus/kr1.md",
        { created: "2026-10-01T10:00:00+03:00", modified: "2026-11-20T10:00:00+03:00" },
      ],
      [
        "prep/calculus/kr2.md",
        { created: "2026-10-15T10:00:00+03:00", modified: "2026-11-28T10:00:00+03:00" },
      ],
    ]);

    expect(coursePages(course, { catalog, contents: new Map(), dates: known })[0]).toMatchObject({
      created: "2026-10-01T10:00:00+03:00",
      modified: "2026-11-28T10:00:00+03:00",
    });
    // Without dates from git the course page has no creation date either.
    const [undated] = coursePages(course, { catalog, contents: new Map(), dates });
    expect(undated?.created).toBeUndefined();
  });
});

describe("syllabus pages", () => {
  it("are dated by their data files, the list by the newest and the oldest of them", () => {
    const entry = { credits: 8, hasGrading: true, modules: [1, 4], status: "обязательный" };
    const index = PudIndexSchema.parse([
      { ...entry, id: "algebra", title: "Алгебра" },
      { ...entry, id: "calculus", title: "Математический анализ" },
      { ...entry, hasGrading: false, id: "russian", title: "Русский язык" },
    ]);
    const sections = documentSections(
      CatalogSchema.parse({ lectures: {} }),
      new Map([
        ["pud/algebra.yaml", { created: "2026-12-01", modified: "2026-12-05" }],
        ["pud/calculus.yaml", { created: "2026-12-02", modified: "2026-12-20" }],
      ]),
      index,
    );
    expect(sections[0]?.pages).toMatchObject([
      { created: "2026-12-01", modified: "2026-12-20", route: "programs" },
      { modified: "2026-12-05", route: "programs/algebra", source: "pud/algebra.yaml" },
      { modified: "2026-12-20", route: "programs/calculus" },
      { route: "programs/russian" },
    ]);
    expect(sections.at(-1)?.pages[0]).toMatchObject({ source: "agents/grades.md" });
    // Without grading rules there is nothing to calculate.
    expect(sections.at(-1)?.pages.map((page) => page.route)).toEqual([
      "grades",
      "grades/calculator",
      "grades/calculator/algebra",
      "grades/calculator/calculus",
    ]);
  });
});
