import { describe, expect, it } from "vitest";

import { calculateGrade, markFields, parseMark } from "#web/domain/pud-calculator.ts";
import { gradeRows } from "#web/domain/pud-grading.ts";
import { PudPageSchema } from "#web/domain/pud.ts";

const stageOf = (stage: object) => {
  const [parsed] = PudPageSchema.parse({
    card: "https://www.hse.ru/ba/se/courses/1.html",
    credits: 8,
    grading: [{ modules: [1, 2], rounding: "", rounding_by_default: false, wrap: false, ...stage }],
    id: "algebra",
    modules: [1, 4],
    status: "обязательный",
    teachers: [],
    title: "Алгебра",
  }).grading;
  if (parsed === undefined) {
    throw new Error("No stage");
  }
  return parsed;
};

const WORKS = [
  { name: "КР", weight: 0.4 },
  { name: "ДЗ", weight: 0.6 },
];
const gradeOf = (stage: object, typed: Record<string, string>, isExamTaken = false) =>
  calculateGrade(stageOf(stage), isExamTaken, typed);

describe("grade calculator", () => {
  it("reads a decimal comma and refuses what cannot be a mark", () => {
    expect(["7,5", "7.", " 10 ", "0"].map((text) => parseMark(text, 10))).toEqual([7.5, 7, 10, 0]);
    expect(["10,1", "-1", "abc", "1e1", "1.2.3", "."].map((text) => parseMark(text, 10))).toEqual(
      Array.from({ length: 6 }, () => null),
    );
    expect(parseMark(" ", 10)).toBeUndefined();
  });

  it("gives nothing without marks and counts empty fields as zeros", () => {
    expect(gradeOf({ elements: WORKS }, {})).toBeUndefined();
    expect(gradeOf({ elements: WORKS }, { КР: "5" })).toMatchObject({
      isComplete: false,
      value: 2,
    });
  });

  it.each([
    ["arithmetic", "3,5", 4],
    ["arithmetic", "3,49", 3],
    ["floor", "7,9", 7],
    ["floor_below_4", "3,9", 3],
    ["floor_below_4", "4,5", 5],
  ])("rounds with %s: %s is %i", (rounding_mode, mark, rounded) => {
    expect(gradeOf({ elements: WORKS, rounding_mode }, { ДЗ: mark, КР: mark })?.rounded).toBe(
      rounded,
    );
  });

  it("averages parts, and a bonus does not lift the grade over 10", () => {
    const parts = [{ name: "КР-1" }, { name: "КР-2" }];
    const elements = [
      { name: "КР", parts, weight: 1 },
      { name: "Бонус", weight: 0.1 },
    ];
    const typed = { Бонус: "0", "КР/КР-1": "6", "КР/КР-2": "9" };
    expect(gradeOf({ elements }, typed)?.value).toBe(7.5);
    expect(gradeOf({ elements }, { Бонус: "10", "КР/КР-1": "10", "КР/КР-2": "10" })?.value).toBe(
      10,
    );
  });

  it("replaces the grade with the lowest blocking work under its threshold", () => {
    const elements = WORKS.map((work) => ({ ...work, blocking: true, threshold: 0.35 }));
    expect(gradeOf({ elements }, { ДЗ: "10", КР: "3,4" })).toMatchObject({
      failed: { name: "КР" },
      rounded: 3,
      value: 3.4,
    });
    expect(gradeOf({ elements }, { ДЗ: "10", КР: "3,5" })?.failed).toBeUndefined();
    expect(gradeOf({ elements }, { ДЗ: "10" })?.failed).toBeUndefined();
  });

  it("without the optional exam needs the accumulated grade, rounded where the syllabus says so", () => {
    const exam = { skip_from: 4, skip_rounded: true, weight: 0.7, when: "" };
    const typed = { ДЗ: "3,6", КР: "3,6" };
    expect(gradeOf({ elements: WORKS, optional_exam: exam }, typed)).toMatchObject({
      examNeededBelow: undefined,
      rounded: 4,
    });
    const strict = { ...exam, skip_rounded: false };
    expect(gradeOf({ elements: WORKS, optional_exam: strict }, typed)?.examNeededBelow).toBe(4);
    expect(
      gradeOf({ elements: WORKS, optional_exam: exam }, { ...typed, Экзамен: "8" }, true)?.value,
    ).toBeCloseTo(6.68);
  });

  it("gives the fixed grade for skipping the exam", () => {
    const exam = { skip_from: 7.5, skip_grade: 8, weight: 0.6, when: "" };
    expect(gradeOf({ elements: WORKS, optional_exam: exam }, { ДЗ: "10", КР: "10" })?.value).toBe(
      8,
    );
  });

  it("takes points of the grade as they are", () => {
    const stage = stageOf({ elements: WORKS, in_points: true });
    expect(
      gradeRows(stage, false).flatMap((row) => markFields(stage, row).map(({ max }) => max)),
    ).toEqual([4, 6]);
    expect(calculateGrade(stage, false, { ДЗ: "5,5", КР: "3" })?.value).toBe(8.5);
  });
});
