import type { PudStage } from "./pud.ts";

import { type GradeRow, gradeRows } from "./pud-grading.ts";

/** The grade of a stage from the marks a student types in. */

const EPS = 1e-9;
const TOP = 10;

/** What stands in the fields as typed, by `markKey`. */
export type TypedMarks = Readonly<Record<string, string>>;

/** A field of the calculator: a work, or a part of a work that is averaged from parts. */
export type MarkField = {
  readonly key: string;
  /** Out of 10, or the points the work brings when the syllabus counts in points. */
  readonly max: number;
  readonly weight: number;
};

export const markKey = (work: string, part?: string): string =>
  part === undefined ? work : `${work}/${part}`;

const cleaned = (value: number): number => Math.round(value * 1e6) / 1e6;

export const markFields = (stage: PudStage, row: GradeRow): readonly MarkField[] => {
  const maxOf = (weight: number): number => (stage.in_points ? cleaned(weight * TOP) : TOP);
  return row.parts.length === 0
    ? [{ key: markKey(row.name), max: maxOf(row.weight), weight: row.weight }]
    : row.parts.map((part) => ({
        key: markKey(row.name, part.name),
        max: maxOf(part.weight),
        weight: part.weight,
      }));
};

/** `7,5` and `7.5` → 7.5; `undefined` for an empty field; `null` for what cannot be a mark. */
export const parseMark = (text: string | undefined, max: number): null | number | undefined => {
  const typed = text?.trim().replace(",", ".") ?? "";
  if (typed === "") {
    return undefined;
  }
  const isNumber = /^[\d.]+$/u.test(typed);
  const mark = isNumber ? Number(typed) : NaN;
  return mark <= max + EPS ? mark : null;
};

const roundHalfUp = (value: number): number => Math.floor(value + 0.5 + EPS);

const ROUND: Readonly<Record<PudStage["rounding_mode"], (value: number) => number>> = {
  arithmetic: roundHalfUp,
  floor: (value) => Math.floor(value + EPS),
  floor_below_4: (value) => (value < 4 - EPS ? Math.floor(value + EPS) : roundHalfUp(value)),
};

export type CalculatedGrade = {
  /** The blocking work under its threshold whose mark became the grade. */
  readonly failed: GradeRow | undefined;
  readonly isComplete: boolean;
  /** Not enough for the grade without the exam: the least accumulated grade it takes. */
  readonly examNeededBelow: number | undefined;
  readonly rounded: number;
  readonly value: number;
};

type Counted = { readonly isComplete: boolean; readonly points: number; readonly row: GradeRow };

const countRow = (stage: PudStage, row: GradeRow, typed: TypedMarks): Counted => {
  const points = markFields(stage, row).map(({ key, max, weight }) => {
    const mark = parseMark(typed[key], max);
    return typeof mark === "number" ? (weight * TOP * mark) / max : undefined;
  });
  return {
    isComplete: points.every((part) => part !== undefined),
    points: points.reduce<number>((sum, part = 0) => sum + part, 0),
    row,
  };
};

/** The mark of a whole work out of 10. */
const markOf = ({ points, row }: Counted): number => cleaned(points / row.weight);

const lowestFailed = (counted: readonly Counted[]): Counted | undefined =>
  counted
    .filter(
      (work) =>
        work.isComplete &&
        work.row.threshold !== undefined &&
        markOf(work) < work.row.threshold - EPS,
    )
    .toSorted((a, b) => markOf(a) - markOf(b))[0];

const hasMarks = (stage: PudStage, rows: readonly GradeRow[], typed: TypedMarks): boolean =>
  rows
    .flatMap((row) => markFields(stage, row))
    .some(({ key, max }) => typeof parseMark(typed[key], max) === "number");

type Settled = Pick<CalculatedGrade, "examNeededBelow" | "value">;

/** What the accumulated grade becomes when the student does not go to the optional exam. */
const skipExam = (stage: PudStage, value: number): Settled => {
  const { optional_exam: exam } = stage;
  if (exam === undefined) {
    return { examNeededBelow: undefined, value };
  }
  const compared = exam.skip_rounded ? ROUND[stage.rounding_mode](value) : value;
  return compared >= exam.skip_from - EPS
    ? { examNeededBelow: undefined, value: exam.skip_grade ?? value }
    : { examNeededBelow: exam.skip_from, value };
};

/** `undefined` until there is at least one mark. Empty fields count as zeros and leave the grade incomplete. */
export const calculateGrade = (
  stage: PudStage,
  isExamTaken: boolean,
  typed: TypedMarks,
): CalculatedGrade | undefined => {
  const rows = gradeRows(stage, isExamTaken);
  if (!hasMarks(stage, rows, typed)) {
    return undefined;
  }
  const counted = rows.map((row) => countRow(stage, row, typed));
  const isComplete = counted.every((work) => work.isComplete);
  const failed = lowestFailed(counted);
  const sum = counted.reduce((total, { points }) => total + points, 0);
  const value = failed === undefined ? cleaned(Math.min(TOP, sum)) : markOf(failed);
  const settled =
    isComplete && !isExamTaken ? skipExam(stage, value) : { examNeededBelow: undefined, value };
  return {
    ...settled,
    failed: failed?.row,
    isComplete,
    rounded: ROUND[stage.rounding_mode](settled.value),
  };
};
