import { z } from "zod";

import type { PudStage } from "./pud.ts";

import { type Marks, sumPoints, totalPoints } from "./pud-calculator.ts";
import { type GradeRow, gradeRows } from "./pud-grading.ts";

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

/** «бпи-261», «261» → «БПИ261». Whether there is such a group is for the Worker to say. */
export const tidyGroup = (text: string): string => {
  const group = text.toUpperCase().replaceAll(/[\s-]/gu, "");
  return /^\d/u.test(group) ? `БПИ${group}` : group;
};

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

/** `8.25` → `8,25`, `10` → `10`: as in the sheet, up to two digits. */
const exactMark = (mark: number): string =>
  mark.toLocaleString("ru-RU", { maximumFractionDigits: 2 });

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

export type AccumulatedGrade = {
  /** What an element adds to the grade, by its name. */
  readonly byElement: ReadonlyMap<
    string,
    { readonly points: number | undefined; readonly weight: number }
  >;
  readonly sum: number;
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
          points: hasMark(row, marks) ? sumPoints(stage, [row], marks) : undefined,
          weight: row.weight,
        },
      ]),
    ),
    sum: totalPoints(stage, rows, marks),
  };
};
