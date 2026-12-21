import { describe, expect, it } from "vitest";

import {
  currentStage,
  formatWeight,
  isSession,
  modulesLabel,
  planLink,
  PudIndexSchema,
  PudPageSchema,
  stageFormulas,
  totalWeight,
  whenSpan,
} from "#web/domain/pud.ts";

describe("pud", () => {
  it("writes weights as percents with a decimal comma", () => {
    expect(formatWeight(0.27)).toBe("27\u{A0}%");
    expect(formatWeight(0.105)).toBe("10,5\u{A0}%");
    expect(formatWeight(0.06)).toBe("6\u{A0}%");
    expect(formatWeight(1 / 3)).toBe("33,3\u{A0}%");
  });

  it("names a span of modules", () => {
    expect(modulesLabel([1, 2])).toBe("Модули 1–2");
    expect(modulesLabel([3, 3])).toBe("Модуль 3");
  });

  it("opens the grading of the modules going on", () => {
    const stages = [
      { elements: [], formulas: [], modules: [1, 2] as [number, number], notes: [] },
      { elements: [], formulas: [], modules: [3, 4] as [number, number], notes: [] },
    ];
    expect(currentStage(stages, "2026-12-21")).toBe(0);
    expect(currentStage(stages, "2027-01-15")).toBe(1);
    expect(currentStage(stages, "2027-08-01")).toBe(1);
    expect(currentStage(stages.slice(0, 1), "2027-05-01")).toBe(0);
  });

  it("reads the modules of an element from its timing", () => {
    expect(whenSpan("сессия модуля 2", [1, 2])).toEqual([2, 2]);
    expect(whenSpan("модули 1–3", [1, 3])).toEqual([1, 3]);
    expect(whenSpan(undefined, [3, 4])).toEqual([3, 4]);
    expect(isSession("сессия модуля 4")).toBe(true);
  });

  it("writes the decimals of a formula with commas", () => {
    const stage = {
      elements: [],
      formulas: [
        { label: "С экзаменом", tex: String.raw`0.105\,\text{КР-1} + 0.7\,\text{Экзамен}` },
      ],
      modules: [1, 2] as [number, number],
      notes: [],
    };
    expect(stageFormulas(stage)).toEqual([
      { label: "С экзаменом", tex: String.raw`0{,}105\,\text{КР-1} + 0{,}7\,\text{Экзамен}` },
    ]);
  });

  it("lets only a long name break between its words in a formula", () => {
    const elements = [
      { blocking: false, name: "Доп. листки", parts: [], weight: 0.4 },
      { blocking: false, name: "Самостоятельная работа дома", parts: [], weight: 0.7 },
    ];
    const stage = { elements, formulas: [], modules: [1, 2] as [number, number], notes: [] };
    expect(totalWeight(stage)).toBeCloseTo(1.1);
    expect(stageFormulas(stage)[0]?.tex).toBe(
      String.raw`0{,}4\,\text{Доп. листки} + 0{,}7\,\text{Самостоятельная}\ \allowbreak\text{работа}\ \allowbreak\text{дома}`,
    );
  });

  it("reads a page with split weights", () => {
    const page = PudPageSchema.parse({
      card: "https://www.hse.ru/ba/se/courses/1.html",
      credits: 8,
      grading: [
        {
          elements: [
            {
              name: "ИДЗ",
              parts: [
                { name: "ИДЗ-1", weight: 0.06 },
                { name: "ИДЗ-2", weight: 0.06, date: "2026-12-25" },
              ],
              weight: 0.12,
            },
          ],
          modules: [1, 2],
        },
      ],
      id: "algebra",
      modules: [1, 4],
      status: "обязательный",
      teachers: [{ name: "Михайлец Екатерина Викторовна" }],
      title: "Алгебра",
    });
    expect(page.grading[0]?.elements[0]?.parts[1]?.date).toBe("2026-12-25");
    expect(page.rules).toEqual([]);
  });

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
