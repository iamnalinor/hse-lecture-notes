import { describe, expect, it } from "vitest";

import { accumulate, type GradedElement, type GradedPart, partShare } from "#web/domain/grades.ts";
import { calculateGrade, markFields, typeMark } from "#web/domain/pud-calculator.ts";
import { formatTotal, gradeRows } from "#web/domain/pud-grading.ts";
import { PudPageSchema } from "#web/domain/pud.ts";

const stageOf = (stage: object) => {
  const [parsed] = PudPageSchema.parse({
    card: "https://www.hse.ru/ba/se/courses/1.html",
    credits: 8,
    grading: [{ modules: [1, 2], rounding: "", rounding_by_default: false, ...stage }],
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

const same = (value: number) => ({ high: value, low: value });
const partOf = (part: Partial<GradedPart> & { readonly name: string }): GradedPart => ({
  cases: [],
  ...part,
});
const elementOf = (element: Partial<GradedElement> & { readonly name: string }): GradedElement => ({
  cases: [],
  guessed: false,
  parts: [],
  unknown: false,
  ...element,
});

const WORKS = [
  { name: "КР", weight: 0.4 },
  { name: "ДЗ", weight: 0.6 },
];
const gradeOf = (stage: object, marks: Record<string, number>, isExamTaken = false) =>
  calculateGrade(stageOf(stage), isExamTaken, marks);

describe("grade calculator", () => {
  it("gives nothing without marks and counts empty fields as zeros", () => {
    expect(gradeOf({ elements: WORKS }, {})).toBeUndefined();
    expect(gradeOf({ elements: WORKS }, { КР: 5 })).toMatchObject({ isFailed: false, value: 2 });
  });

  it.each([
    ["arithmetic", 3.5, 4],
    ["arithmetic", 3.49, 3],
    ["floor", 7.9, 7],
    ["floor_below_4", 3.9, 3],
    ["floor_below_4", 4.5, 5],
  ])("rounds with %s: %s is %i", (rounding_mode, mark, rounded) => {
    expect(gradeOf({ elements: WORKS, rounding_mode }, { ДЗ: mark, КР: mark })?.rounded).toBe(
      rounded,
    );
  });

  it("rounds the sum up to hundredths first when the sheet of the course does, for both pages", () => {
    const elements = [{ name: "КР", weight: 1 }];
    const sheetRule = { elements, sum_rounded_up: true };
    expect(gradeOf({ elements }, { КР: 6.491 })).toMatchObject({ rounded: 6, value: 6.491 });
    expect(gradeOf(sheetRule, { КР: 6.491 })).toMatchObject({ rounded: 7, value: 6.5 });
    expect(gradeOf(sheetRule, { КР: 6.49 })).toMatchObject({ rounded: 6, value: 6.49 });
    const calculator = {
      isExamTaken: false,
      marks: { КР: 6.491 },
      modules: [1, 2] as [number, number],
    };
    expect(accumulate(stageOf(sheetRule), { calculator, elements: [] }).sum).toEqual(same(6.5));
  });

  it("rounds the marks of the works before the sum where the syllabus says so", () => {
    const parts = [{ name: "ИДЗ-1" }, { name: "ИДЗ-2" }];
    const elements = [
      { name: "КР", rounded: true, weight: 0.5 },
      { name: "ИДЗ", parts, rounded: true, weight: 0.5 },
    ];
    // 7 and the mean of 7 and 8, which stays 7.5.
    const marks = { "ИДЗ/ИДЗ-1": 7.4, "ИДЗ/ИДЗ-2": 7.5, КР: 7.4 };
    expect(gradeOf({ elements }, marks)?.value).toBe(7.25);
  });

  it("averages parts, and a bonus does not lift the grade over 10", () => {
    const parts = [{ name: "КР-1" }, { name: "КР-2" }];
    const elements = [
      { name: "КР", parts, weight: 1 },
      { name: "Бонус", weight: 0.1 },
    ];
    const marks = { Бонус: 0, "КР/КР-1": 6, "КР/КР-2": 9 };
    expect(gradeOf({ elements }, marks)?.value).toBe(7.5);
    expect(gradeOf({ elements }, { Бонус: 10, "КР/КР-1": 10, "КР/КР-2": 10 })?.value).toBe(10);
  });

  it("weighs a work by the syllabus while the sheet has fewer of them", () => {
    const parts = [{ name: "ИДЗ-1" }, { name: "ИДЗ-2" }];
    const stage = stageOf({
      elements: [
        { name: "ИДЗ", parts, weight: 0.12 },
        { name: "Quiz", weight: 0.88 },
      ],
    });
    const calculator = {
      isExamTaken: false,
      marks: { "ИДЗ/ИДЗ-1": 10 },
      modules: [1, 2] as [number, number],
    };
    const { byElement } = accumulate(stage, { calculator, elements: [] });
    const shareOf = (name: string, works: string[]) => {
      const share = byElement.get(name);
      const marked = works.map((work) => partOf({ ...same(10), name: work }));
      const [first] = marked;
      return share === undefined || first === undefined
        ? undefined
        : partShare(elementOf({ name, parts: marked }), first, share);
    };
    expect(shareOf("ИДЗ", ["ИДЗ-1"])).toEqual({ points: same(0.6), weight: 0.06 });
    // The syllabus does not list the quizzes: they are counted in the sheet.
    expect(shareOf("Quiz", ["Quiz 1", "Quiz 2"])).toEqual({ points: same(4.4), weight: 0.44 });
  });

  it("does not accumulate more than the top grade", () => {
    const stage = stageOf({ elements: [...WORKS, { name: "Бонус", weight: 0.05 }] });
    const marks = { Бонус: 10, ДЗ: 10, КР: 10 };
    const calculator = { isExamTaken: false, marks, modules: [1, 2] as [number, number] };
    expect(accumulate(stage, { calculator, elements: [] }).sum).toEqual(same(10));
  });

  it("carries ranges and guesses into the sum, and takes the weight a work comes with", () => {
    const stage = stageOf({ elements: [...WORKS] });
    const work = partOf({ earned: { high: 2, low: 1 }, high: 7, low: 3.5, name: "ДЗ-1", worth: 4 });
    const bonus = partOf({ earned: same(0.5), ...same(1), name: "Бонусы" });
    const homework = elementOf({
      guessed: true,
      high: 8,
      low: 6,
      name: "ДЗ",
      parts: [work, bonus],
    });
    const calculator = {
      isExamTaken: false,
      marks: { ДЗ: 8, КР: 5 },
      modules: [1, 2] as [number, number],
    };
    const grade = accumulate(stage, { calculator, elements: [homework] });
    const share = grade.byElement.get("ДЗ");
    const weight = share?.weight ?? 0;
    expect(share?.points?.low).toBeCloseTo(6 * weight);
    expect(share?.points?.high).toBeCloseTo(8 * weight);
    expect(grade.sum.high - grade.sum.low).toBeCloseTo(2 * weight);
    expect(grade.isGuessed).toBe(true);
    const shareOf = (part: typeof work) =>
      share === undefined ? undefined : partShare(homework, part, share);
    expect(shareOf(work)).toEqual({
      points: { high: 2 * weight, low: weight },
      weight: (weight * 4) / 10,
    });
    expect(shareOf(bonus)).toEqual({ points: same(0.5 * weight), weight: undefined });
  });

  it("fails the semester for a blocking work under its threshold", () => {
    const elements = WORKS.map((work) => ({ ...work, blocking: true, threshold: 0.35 }));
    expect(gradeOf({ elements }, { ДЗ: 10, КР: 3.4 })).toMatchObject({
      isFailed: true,
      rounded: 7,
      value: 7.36,
    });
    expect(gradeOf({ elements }, { ДЗ: 10, КР: 3.5 })?.isFailed).toBe(false);
    // An empty work counts as a zero.
    expect(gradeOf({ elements }, { ДЗ: 10 })?.isFailed).toBe(true);
  });

  it("takes the mark of the failed exam for the grade where the syllabus says so", () => {
    const exam = { blocking: true, fail_is_grade: true, name: "Экзамен", threshold: 0.3 };
    const elements = [
      { name: "ДЗ", weight: 0.6 },
      { ...exam, weight: 0.4 },
    ];
    const failed = { isFailed: true, rounded: 2, value: 2 };
    expect(gradeOf({ elements }, { ДЗ: 10, Экзамен: 2 })).toEqual(failed);
    expect(gradeOf({ elements }, { ДЗ: 10, Экзамен: 3 })).toMatchObject({ value: 7.2 });
    const both = elements.map((work) => ({ ...exam, ...work }));
    expect(gradeOf({ elements: both }, { ДЗ: 2.5, Экзамен: 2 })).toEqual(failed);
    // The exam is still ahead: the sum so far, which is not a grade yet.
    expect(gradeOf({ elements }, { ДЗ: 10 })).toMatchObject({ isFailed: true, value: 6 });
  });

  it("does not let skip the exam with a missed work where the syllabus says so", () => {
    const exam = { skip_from: 4, skip_needs_all: true, weight: 1, when: "" };
    const stage = { elements: WORKS, optional_exam: exam };
    expect(gradeOf(stage, { ДЗ: 10 })).toMatchObject({ isFailed: true, value: 6 });
    expect(gradeOf(stage, { ДЗ: 10, КР: 0 })?.isFailed).toBe(false);
    expect(gradeOf(stage, { Экзамен: 8 }, true)).toMatchObject({ isFailed: false, value: 8 });
  });

  it("does not round long marks of the sheets up to the next grade", () => {
    const grade = gradeOf({ elements: WORKS }, { ДЗ: 6.499999996, КР: 6.499999996 });
    expect(grade?.rounded).toBe(6);
    expect(formatTotal(grade?.value ?? 0)).toBe("6,49");
  });

  it("without the optional exam needs the accumulated grade, rounded where the syllabus says so", () => {
    const exam = { skip_from: 4, skip_rounded: true, weight: 0.7, when: "" };
    const marks = { ДЗ: 3.6, КР: 3.6 };
    expect(gradeOf({ elements: WORKS, optional_exam: exam }, marks)).toMatchObject({
      isFailed: false,
      rounded: 4,
    });
    const low = { ДЗ: 3.4, КР: 3.4 };
    expect(gradeOf({ elements: WORKS, optional_exam: exam }, low)?.isFailed).toBe(true);
    const fixed = { elements: WORKS, optional_exam: { ...exam, skip_from: 7.5 } };
    expect(gradeOf(fixed, marks)?.isFailed).toBe(true);
    const floored = { elements: WORKS, optional_exam: exam, rounding_mode: "floor" };
    expect(gradeOf(floored, marks)?.isFailed).toBe(true);
    const strict = { ...exam, skip_rounded: false };
    expect(gradeOf({ elements: WORKS, optional_exam: strict }, marks)?.isFailed).toBe(true);
    expect(
      gradeOf({ elements: WORKS, optional_exam: exam }, { ...marks, Экзамен: 8 }, true)?.value,
    ).toBeCloseTo(6.68);
  });

  it.each([
    [{ ДЗ: 6.49, КР: 6.49 }, 6, "6,49"],
    // 6.496: two digits must not turn it into a 6,50, which becomes 7.
    [{ ДЗ: 6.5, КР: 6.49 }, 6, "6,49"],
    [{ ДЗ: 6.5, КР: 6.5 }, 7, "6,50"],
    [{ ДЗ: 5.5, КР: 8 }, 7, "6,50"],
  ])("does not promise a grade that %j does not give", (marks, rounded, shown) => {
    const grade = gradeOf({ elements: WORKS }, marks);
    expect(grade?.rounded).toBe(rounded);
    expect(formatTotal(grade?.value ?? 0)).toBe(shown);
  });

  it("gives the fixed grade for skipping the exam", () => {
    const exam = { skip_from: 7.5, skip_grade: 8, weight: 0.6, when: "" };
    expect(gradeOf({ elements: WORKS, optional_exam: exam }, { ДЗ: 10, КР: 10 })?.value).toBe(8);
    // An empty work is a zero here too: 6 is not enough without the exam.
    expect(gradeOf({ elements: WORKS, optional_exam: exam }, { ДЗ: 10 })).toMatchObject({
      isFailed: true,
      value: 6,
    });
  });

  it.each([
    ["", 10, ""],
    ["7", 10, "7"],
    ["7.", 10, "7,"],
    [" 7.5 ", 10, "7,5"],
    ["99", 10, "9,9"],
    ["11", 10, "1,1"],
    ["10", 10, "10"],
    ["100", 10, "10,0"],
    ["105", 10, undefined],
    ["10,5", 10, undefined],
    ["6,72", 10, "6,72"],
    ["9,999", 10, "9,99"],
    ["825", 10, "8,25"],
    ["10,01", 10, undefined],
    [",", 10, "0,"],
    [",5", 10, "0,5"],
    ["0", 10, "0"],
    ["05", 10, "0,5"],
    ["07,5", 10, "7,5"],
    ["1,2,3", 10, undefined],
    ["-5", 10, undefined],
    ["1e1", 10, undefined],
    ["35", 4, "3,5"],
    ["45", 4, undefined],
    ["7", 4, undefined],
    ["5", 0.5, "0,5"],
    ["7", 0.5, undefined],
  ])("shows %j typed for a mark up to %d as %j", (text, max, shown) => {
    expect(typeMark(text, max)).toBe(shown);
  });

  it("takes points of the grade as they are", () => {
    const stage = stageOf({ elements: WORKS, in_points: true });
    expect(
      gradeRows(stage, false).flatMap((row) => markFields(stage, row).map(({ max }) => max)),
    ).toEqual([4, 6]);
    expect(calculateGrade(stage, false, { ДЗ: 5.5, КР: 3 })?.value).toBe(8.5);
  });
});

it("caps seminars at eight while keeping the ten-point scale", () => {
  const stage = stageOf({
    elements: [
      { name: "Семинары", weight: 0.5, input_max: 8 },
      { name: "Экзамен", weight: 0.5 },
    ],
  });
  const fields = gradeRows(stage, false).flatMap((row) => markFields(stage, row));
  expect(fields[0]).toMatchObject({ inputMax: 8, max: 10 });
  expect(calculateGrade(stage, false, { Семинары: 8 })?.value).toBe(4);
  expect(calculateGrade(stage, false, { Семинары: 10, Экзамен: 10 })?.value).toBe(9);
});
