import { z } from "zod";

import type { PudStage } from "./pud.ts";

import { type Marks, pointsOf, sumPoints, totalPoints } from "./pud-calculator.ts";
import { cutTo, type GradeRow, gradeRows } from "./pud-grading.ts";

/**
Marks of a student as `POST /v1/grades` gives them. Which courses, elements and notes there are is decided by the
Worker (`backend/src/grades/courses.ts`): the site draws the answer.
*/

export const GRADES_TITLE = "Мои оценки";
export const CALCULATOR_TITLE = "Калькулятор";
/** The section in the header. */
export const GRADES_SECTION = "Оценки";
export const GRADES_DESCRIPTION =
  "Оценки 1 курса ПИ ФКН по ФИО и группе: баллы за каждую работу и накопленная оценка по курсам.";
export const CALCULATOR_DESCRIPTION =
  "Калькулятор оценки по курсам 1 курса ПИ ФКН: итог по оценкам за элементы контроля.";

const BoundSchema = z.number().optional();
const RangeSchema = z.object({ high: BoundSchema, low: BoundSchema });
const PartSchema = RangeSchema.extend({ max: z.number().optional(), name: z.string() });
const ElementSchema = RangeSchema.extend({
  guessed: z.boolean().default(false),
  name: z.string(),
  note: z.string().optional(),
  open: z.boolean().default(false),
  parts: z.array(PartSchema).default([]),
});
const CalculatorSchema = z.object({
  isExamTaken: z.boolean(),
  marks: z.record(z.string(), z.number()),
  modules: z.tuple([z.number(), z.number()]),
});
const CourseSchema = z.object({
  calculator: CalculatorSchema,
  elements: z.array(ElementSchema),
  hasTotal: z.boolean(),
  id: z.string(),
  note: z.string().optional(),
  title: z.string(),
  updatedAt: z.number(),
});

export const GradesSchema = z.object({ courses: z.array(CourseSchema), group: z.string() });
export type Grades = z.infer<typeof GradesSchema>;
export type GradedCourse = Grades["courses"][number];
export type GradedElement = GradedCourse["elements"][number];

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

/** «7,5», «5,25–7» for bounds; `undefined` while there is no mark. */
export const markText = ({
  high,
  low,
}: Pick<GradedElement, "high" | "low">): string | undefined => {
  if (low === undefined || high === undefined) {
    return undefined;
  }
  return low === high ? exactMark(low) : `${exactMark(low)}–${exactMark(high)}`;
};

/** What a work adds to the grade; no points while it has no mark. */
export type Share = { readonly points: number | undefined; readonly weight: number };

export type ElementShare = Share & {
  /** The works the syllabus lists inside the element, those not in the sheet yet too. */
  readonly partWeights: ReadonlyMap<string, number>;
};

export type AccumulatedGrade = {
  readonly byElement: ReadonlyMap<string, ElementShare>;
  readonly sum: number;
};

/** A work the syllabus does not list weighs the same as the others: in every sheet the element is their average. */
export const partShare = (
  { parts }: GradedElement,
  { low, max = 10, name }: GradedElement["parts"][number],
  whole: ElementShare,
): Share => {
  const weight = whole.partWeights.get(name) ?? whole.weight / parts.length;
  return { points: low === undefined ? undefined : pointsOf({ max, weight }, low), weight };
};

const hasMark = (row: GradeRow, marks: Marks): boolean =>
  Object.keys(marks).some((key) => key === row.name || key.startsWith(`${row.name}/`));

/** The marks by the formula of the syllabus. */
export const accumulate = (
  stage: PudStage,
  { isExamTaken, marks }: GradedCourse["calculator"],
): AccumulatedGrade => {
  const rows = gradeRows(stage, isExamTaken);
  return {
    byElement: new Map(
      rows.map((row) => [
        row.name,
        {
          partWeights: new Map(row.parts.map((part) => [part.name, part.weight])),
          points: hasMark(row, marks) ? sumPoints(stage, [row], marks) : undefined,
          weight: row.weight,
        },
      ]),
    ),
    sum: totalPoints(stage, rows, marks),
  };
};
