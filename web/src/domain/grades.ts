import { z } from "zod";

import type { PudStage } from "./pud.ts";

import { type Marks, pointsOf, settledMark, sumPoints, totalPoints } from "./pud-calculator.ts";
import { cutTo, formatTotal, type GradeRow, gradeRows } from "./pud-grading.ts";

/**
Marks of a student as `POST /v1/grades` gives them. Which courses, elements and notes there are is decided by the
Worker (`backend/src/grades/courses.ts`): the site draws the answer.
*/

export const GRADES_TITLE = "Мои оценки";
export const CALCULATOR_TITLE = "Калькулятор";
/** The section in the header; on the calculator the header names the calculator. */
export const GRADES_SECTION = "Оценки";
export const GRADES_DESCRIPTION =
  "Оценки 1 курса ПИ ФКН по ФИО и группе: баллы за каждую работу и накопленная оценка по курсам.";
export const CALCULATOR_DESCRIPTION =
  "Калькулятор оценки по курсам 1 курса ПИ ФКН: итог по оценкам за элементы контроля.";

const BoundSchema = z.number().optional();
const RangeSchema = z.object({ high: BoundSchema, low: BoundSchema });
/** One of the marks a range is between, and when it is that one. */
const CaseSchema = z.object({ mark: z.number(), when: z.string() });
const PartSchema = RangeSchema.extend({
  cases: z.array(CaseSchema).default([]),
  /** Points out of the 10 of the element, for works that do not weigh the same. */
  earned: z.object({ high: z.number(), low: z.number() }).optional(),
  max: z.number().optional(),
  name: z.string(),
  /** The most it can earn; a bonus has none. */
  worth: z.number().optional(),
});
const ElementSchema = RangeSchema.extend({
  cases: z.array(CaseSchema).default([]),
  guessed: z.boolean().default(false),
  name: z.string(),
  note: z.string().optional(),
  parts: z.array(PartSchema).default([]),
  /** The sheets never have it: no mark is not the same as «not graded yet». */
  unknown: z.boolean().default(false),
});
const CalculatorSchema = z.object({
  isExamTaken: z.boolean(),
  marks: z.record(z.string(), z.number()),
  modules: z.tuple([z.number(), z.number()]),
});
const CourseSchema = z.object({
  calculator: CalculatorSchema,
  elements: z.array(ElementSchema),
  id: z.string(),
  note: z.string().optional(),
  title: z.string(),
  updatedAt: z.number(),
});

export const GradesSchema = z.object({ courses: z.array(CourseSchema), group: z.string() });
export type Grades = z.infer<typeof GradesSchema>;
export type GradedCourse = Grades["courses"][number];
export type GradedElement = GradedCourse["elements"][number];
export type GradedPart = GradedElement["parts"][number];

/** Each sheet is read at a time of its own: the marks are as fresh as the one read longest ago. */
export const updatedAt = ({ courses }: Grades): number | undefined =>
  courses.length === 0 ? undefined : Math.min(...courses.map((course) => course.updatedAt));

export const StudentSchema = z.object({ group: z.string(), name: z.string() });
export type Student = z.infer<typeof StudentSchema>;

/** The groups of the first year: БПИ261 … БПИ2610, without a hyphen as in the sheets. */
export const GROUPS: readonly string[] = Array.from(
  { length: 10 },
  (_, at) => `БПИ26${String(at + 1)}`,
);

export const tidyName = (text: string): string =>
  text
    .trim()
    .split(/\s+/u)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");

/** «Примеров Афанасий Борисович» → «Афанасий Примеров, БПИ261». */
export const studentLabel = ({ group, name }: Student): string => {
  const [surname = "", given = ""] = name.split(" ", 2);
  return `${given} ${surname}, ${group}`;
};

/** `8.25` → `8,25`, `10` → `10`, `6.499` → `6,49`: as in the sheet, up to two digits, cut rather than rounded. */
export const exactMark = (mark: number): string =>
  cutTo(mark, 2).toLocaleString("ru-RU", { maximumFractionDigits: 2 });

/** A mark out of ten has a digit after the comma, `4` → `4,0`; only a zero is just a zero. */
export const gradeText = (mark: number): string => {
  const cut = cutTo(mark, 2);
  return cut.toLocaleString("ru-RU", {
    maximumFractionDigits: 2,
    minimumFractionDigits: cut === 0 ? 0 : 1,
  });
};

/** «7,5», «5,25–7,0» for bounds that look different; `undefined` while there is no mark. */
export const markText = (
  { high, low }: Pick<GradedElement, "high" | "low">,
  format: (mark: number) => string,
): string | undefined => {
  return low === undefined || high === undefined
    ? undefined
    : [...new Set([format(low), format(high)])].join("–");
};

/** Points of a grade; the ends differ while a mark in them is a range. */
export type Points = { readonly high: number; readonly low: number };

/** «3,90», «3,10–3,40»: ends that look the same are one number. */
export const pointsText = ({ high, low }: Points): string => {
  const ends = new Set([formatTotal(low), formatTotal(high)]);
  return [...ends].join("–");
};

/** What a work adds to the grade; no points while it has no mark, no weight for a bonus. */
export type Share = {
  readonly points: Points | undefined;
  readonly weight: number | undefined;
};

export type ElementShare = Share & {
  readonly isRounded: boolean;
  readonly weight: number;
  /** The works the syllabus lists inside the element, those not in the sheet yet too. */
  readonly partWeights: ReadonlyMap<string, number>;
};

export type AccumulatedGrade = {
  readonly byElement: ReadonlyMap<string, ElementShare>;
  /** A mark in it is a guess. */
  readonly isGuessed: boolean;
  readonly sum: Points;
};

/** Without a weight of its own a work weighs as in the syllabus, or the same as the others. */
export const partShare = (
  { parts }: GradedElement,
  { earned, high, low, max = 10, name, worth }: GradedPart,
  whole: ElementShare,
): Share => {
  if (earned !== undefined || worth !== undefined) {
    return {
      points:
        earned === undefined
          ? undefined
          : { high: earned.high * whole.weight, low: earned.low * whole.weight },
      weight: worth === undefined ? undefined : (whole.weight * worth) / 10,
    };
  }
  const ownWeight = whole.partWeights.get(name);
  const weight = ownWeight ?? whole.weight / parts.length;
  // Works the syllabus does not list are rounded together, in the mark of the element.
  const isRounded = whole.isRounded && ownWeight !== undefined;
  const pointsFor = (mark: number) => pointsOf({ max, weight }, settledMark(isRounded, mark));
  return {
    points:
      low === undefined || high === undefined
        ? undefined
        : { high: pointsFor(high), low: pointsFor(low) },
    weight,
  };
};

const hasMark = (row: GradeRow, marks: Marks): boolean =>
  Object.keys(marks).some((key) => key === row.name || key.startsWith(`${row.name}/`));

/** The calculator is given the upper ends; the same marks with the lower ones. */
const lowestMarks = ({ calculator, elements }: Pick<GradedCourse, "calculator" | "elements">) => {
  const ranges = new Map<string, Pick<GradedPart, "high" | "low">>([
    ...elements.map((element) => [element.name, element] as const),
    ...elements.flatMap(({ name, parts }) =>
      parts.map((part) => [`${name}/${part.name}`, part] as const),
    ),
  ]);
  return Object.fromEntries(
    Object.entries(calculator.marks).map(([key, mark]) => {
      const range = ranges.get(key);
      return [key, range?.high === mark ? (range.low ?? mark) : mark];
    }),
  );
};

/** The marks by the formula of the syllabus. */
export const accumulate = (
  stage: PudStage,
  course: Pick<GradedCourse, "calculator" | "elements">,
): AccumulatedGrade => {
  const { isExamTaken, marks } = course.calculator;
  const lowest = lowestMarks(course);
  const rows = gradeRows(stage, isExamTaken);
  const rangeOf = (count: (marks: Marks) => number): Points => ({
    high: count(marks),
    low: count(lowest),
  });
  return {
    byElement: new Map(
      rows.map((row) => [
        row.name,
        {
          isRounded: row.isRounded,
          partWeights: new Map(row.parts.map((part) => [part.name, part.weight])),
          points: hasMark(row, marks)
            ? rangeOf((counted) => sumPoints(stage, [row], counted))
            : undefined,
          weight: row.weight,
        },
      ]),
    ),
    isGuessed: course.elements.some(({ guessed, low }) => guessed && low !== undefined),
    sum: rangeOf((counted) => totalPoints(stage, rows, counted)),
  };
};
