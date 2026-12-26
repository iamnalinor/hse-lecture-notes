import { describe, expect, it } from "vitest";

import {
  currentStage,
  formatFieldMark,
  formatTotal,
  formatWeight,
  formulaText,
  gradeFormula,
  gradeRows,
  thresholdText,
} from "#web/domain/pud-grading.ts";
import { PudPageSchema } from "#web/domain/pud.ts";

const BASE = { rounding: "Арифметическое", rounding_by_default: false };

const parse = (...grading: readonly object[]) =>
  PudPageSchema.parse({
    card: "https://www.hse.ru/ba/se/courses/1.html",
    credits: 8,
    grading,
    id: "algebra",
    modules: [1, 4],
    status: "обязательный",
    teachers: [],
    title: "Алгебра",
  });

const stageOf = (stage: object) => {
  const [parsed] = parse({ modules: [1, 2], ...BASE, ...stage }).grading;
  if (parsed === undefined) {
    throw new Error("No stage");
  }
  return parsed;
};

const when = "в течение семестра";
const WORKS = [
  { name: "КР-1", weight: 0.35, when },
  { name: "КР-2", weight: 0.35, when },
  { name: "ДЗ", weight: 0.3, when },
];
const optional = (exam: object) =>
  stageOf({
    elements: WORKS,
    optional_exam: { skip_from: 4, weight: 0.7, when: "сессия модуля 2", ...exam },
  });
const textOf = (stage: ReturnType<typeof stageOf>, isExamTaken: boolean) =>
  formulaText(gradeFormula(stage, isExamTaken));
const weights = (stage: ReturnType<typeof stageOf>, isExamTaken: boolean) =>
  gradeRows(stage, isExamTaken).map((row) => `${row.name} ${formatWeight(row.weight)}`);

describe("grading of a syllabus", () => {
  it("writes weights as percents with a decimal comma", () => {
    expect(formatWeight(0.27)).toBe("27\u{A0}%");
    expect(formatWeight(0.105)).toBe("10,5\u{A0}%");
    expect(formatWeight(1 / 3)).toBe("33,3\u{A0}%");
  });

  it("cuts what is still to be rounded", () => {
    expect([6.496, 6.5, 0.1 + 0.2, 10].map((sum) => formatTotal(sum))).toEqual([
      "6,49",
      "6,50",
      "0,30",
      "10,00",
    ]);
    expect([8, 8.25, 6.496, 6.499999996].map((mark) => formatFieldMark(mark))).toEqual([
      "8,0",
      "8,25",
      "6,49",
      "6,49",
    ]);
  });

  it("shows percentage weights for marks given in grade points", () => {
    const stage = stageOf({ elements: WORKS, in_points: true });
    expect(textOf(stage, false)).toBe("35\u{A0}% · КР-1 + 35\u{A0}% · КР-2 + 30\u{A0}% · ДЗ");
    expect(weights(stage, false)).toEqual(["КР-1 35\u{A0}%", "КР-2 35\u{A0}%", "ДЗ 30\u{A0}%"]);
  });

  it("puts the works before an optional exam in brackets with their share", () => {
    const stage = optional({});
    const works = "0,35 · КР-1 + 0,35 · КР-2 + 0,3 · ДЗ";
    expect(textOf(stage, false)).toBe(works);
    expect(textOf(stage, true)).toBe(`0,3 · (${works}) + 0,7 · Экзамен`);
    expect(weights(stage, false)).toEqual(["КР-1 35\u{A0}%", "КР-2 35\u{A0}%", "ДЗ 30\u{A0}%"]);
    expect(weights(stage, true)).toEqual([
      "КР-1 10,5\u{A0}%",
      "КР-2 10,5\u{A0}%",
      "ДЗ 9\u{A0}%",
      "Экзамен 70\u{A0}%",
    ]);
  });

  it("writes the weight of an exam that replaces everything before it", () => {
    const stage = optional({ weight: 1 });
    expect(textOf(stage, false)).toBe("0,35 · КР-1 + 0,35 · КР-2 + 0,3 · ДЗ");
    expect(textOf(stage, true)).toBe("1 · Экзамен");
    expect(weights(stage, true)).toEqual(["Экзамен 100\u{A0}%"]);
  });

  it("writes the fixed grade of those who skip the exam with its condition", () => {
    const stage = optional({ skip_from: 7.5, skip_grade: 8, weight: 0.6 });
    expect(textOf(stage, false)).toBe("8, если 0,35 · КР-1 + 0,35 · КР-2 + 0,3 · ДЗ ≥ 7,5");
    expect(textOf(stage, true)).toContain("0,4 · (");
    // Also when the exam would replace the works.
    const replaced = optional({ skip_from: 7.5, skip_grade: 8, weight: 1 });
    expect(textOf(replaced, false)).toBe(textOf(stage, false));
  });

  it("lists averaged works under their sum, each with its date and share", () => {
    const stage = stageOf({
      elements: [
        {
          name: "ИДЗ",
          parts: [
            { name: "ИДЗ-1", when: "до 7 ноября" },
            { name: "ИДЗ-2", when: "до 25 декабря" },
          ],
          weight: 0.4,
          when,
        },
        { name: "КР", parts: [{ name: "КР-1" }, { name: "КР-2" }], weight: 0.2, when },
        { blocking: true, name: "Экзамен", threshold: 0.3, weight: 0.4, when: "сессия модуля 2" },
      ],
    });
    const [homework, tests, exam] = gradeRows(stage, false);
    expect(homework).toMatchObject({
      parts: [
        { name: "ИДЗ-1", weight: 0.2, when: "до 7 ноября" },
        { name: "ИДЗ-2", weight: 0.2, when: "до 25 декабря" },
      ],
      when: "",
    });
    expect(tests).toMatchObject({
      parts: [{ when: "" }, { when: "" }],
      when: "в течение семестра",
    });
    expect(exam).toMatchObject({ isExam: true, threshold: 3 });
    expect(thresholdText(3)).toBe("3,0");
  });

  it("opens the semester under way", () => {
    const { grading } = parse(
      { ...BASE, elements: WORKS, modules: [1, 2] },
      { ...BASE, elements: WORKS, modules: [3, 4] },
    );
    expect(currentStage(grading, 2)).toBe(0);
    expect(currentStage(grading, 3)).toBe(1);
    expect(currentStage(grading.slice(1), 1)).toBe(0);
    expect(currentStage(grading, undefined)).toBe(0);
  });
});
