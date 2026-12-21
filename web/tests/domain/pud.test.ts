import { describe, expect, it } from "vitest";

import {
  formatWeight,
  isSession,
  modulesLabel,
  PudIndexSchema,
  PudPageSchema,
  splitPudIndex,
  stageFormulas,
  whenSpan,
} from "#web/domain/pud.ts";

const entry = (id: string, modules: [number, number], extra: Record<string, unknown> = {}) => ({
  credits: 3,
  hasGrading: true,
  id,
  modules,
  status: "обязательный",
  title: id,
  ...extra,
});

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

  it("keeps the seminars apart and courses without credits last", () => {
    const index = PudIndexSchema.parse([
      entry("algebra", [1, 4], { credits: 8 }),
      entry("nis-web", [1, 3], { group: "nis", status: "по выбору" }),
      entry("nis-ios", [1, 3], { group: "nis", status: "по выбору" }),
      entry("pe", [1, 4], { credits: 0 }),
      entry("cpp", [3, 4]),
    ]);
    const split = splitPudIndex(index);
    expect(split.courses.map((e) => e.id)).toEqual(["algebra", "cpp"]);
    expect(split.seminars.map((e) => e.id)).toEqual(["nis-web", "nis-ios"]);
    expect(split.noCredits.map((e) => e.id)).toEqual(["pe"]);
  });

  it("writes the weighted sum when a stage has no formulas, with decimal commas", () => {
    const stage = PudPageSchema.parse({
      card: "https://www.hse.ru/ba/se/courses/1.html",
      credits: 8,
      grading: [
        {
          elements: [
            { name: "КР-1", weight: 0.105 },
            { name: "Экзамен", weight: 0.7 },
          ],
          modules: [1, 2],
        },
      ],
      id: "discrete",
      modules: [1, 4],
      status: "обязательный",
      teachers: [],
      title: "Дискретная математика",
    }).grading[0];
    expect(stage === undefined ? [] : stageFormulas(stage)).toEqual([
      { label: "Итог", tex: String.raw`0{,}105\,\text{КР-1} + 0{,}7\,\text{Экзамен}` },
    ]);
  });

  it("reads the modules of an element from its timing", () => {
    expect(whenSpan("сессия модуля 2", [1, 2])).toEqual([2, 2]);
    expect(whenSpan("модули 1–3", [1, 3])).toEqual([1, 3]);
    expect(whenSpan(undefined, [3, 4])).toEqual([3, 4]);
    expect(isSession("сессия модуля 4")).toBe(true);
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
});
