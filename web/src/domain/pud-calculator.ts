import type { PudStage } from "./pud.ts";

import { type GradeRow, gradeRows } from "./pud-grading.ts";

/** The grade of a stage from the marks a student sets. */

const EPS = 1e-9;
const TOP = 10;

/** The marks set so far, by `markKey`. */
export type Marks = Readonly<Partial<Record<string, number>>>;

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

/** `7,5` → 7.5, `7,` → 7; `undefined` for an empty field. */
export const parseMark = (text: string): number | undefined =>
  text === "" ? undefined : Number(text.replace(",", "."));

type Digits = readonly [whole: string, tenths: string];

/** The first number takes as many digits as fit in the maximum: `99` → `9`, `9`; `105` → `10`, `5`; `07` → `0`, `7`. */
const splitDigits = (digits: string, max: number): Digits | undefined => {
  if (digits.startsWith("0")) {
    return ["0", digits.slice(1)];
  }
  const size = Array.from(digits, (_, at) => digits.length - at).find(
    (length) => Number(digits.slice(0, length)) <= max + EPS,
  );
  if (size === undefined) {
    return max < 1 ? ["0", digits] : undefined;
  }
  return [digits.slice(0, size), digits.slice(size)];
};

const typedDigits = (text: string, max: number): Digits | undefined => {
  const [before = "", after, ...extra] = text.replaceAll(".", ",").split(",");
  if (extra.length > 0 || !/^\d*$/u.test(before + (after ?? ""))) {
    return undefined;
  }
  return after === undefined ? splitDigits(before, max) : [String(Number(before)), after];
};

/**
What a field shows for a typed or pasted text: a point becomes a comma, and digits that do not fit before the comma go
after it (`99` → `9,9`). Tenths only. `undefined` for a text that is not a mark up to the maximum.
*/
export const typeMark = (text: string, max: number): string | undefined => {
  const typed = text.trim();
  if (typed === "") {
    return "";
  }
  const digits = typedDigits(typed, max);
  if (digits === undefined) {
    return undefined;
  }
  const [whole, tenths] = digits;
  const hasComma = tenths !== "" || /[.,]/u.test(typed);
  const shown = hasComma ? `${whole},${tenths.slice(0, 1)}` : whole;
  return (parseMark(shown) ?? 0) <= max + EPS ? shown : undefined;
};

const roundHalfUp = (value: number): number => Math.floor(value + 0.5 + EPS);

const ROUND: Readonly<Record<PudStage["rounding_mode"], (value: number) => number>> = {
  arithmetic: roundHalfUp,
  floor: (value) => Math.floor(value + EPS),
  floor_below_4: (value) => (value < 4 - EPS ? Math.floor(value + EPS) : roundHalfUp(value)),
};

/** What a mark adds to the grade. */
export const pointsOf = ({ max, weight }: MarkField, mark: number): number =>
  cleaned((weight * TOP * mark) / max);

export type CalculatedGrade = {
  /** The blocking work under its threshold: the semester is failed whatever the sum is. */
  readonly failed: GradeRow | undefined;
  readonly isComplete: boolean;
  /** Not enough for the grade without the exam: the least accumulated grade it takes. */
  readonly examNeededBelow: number | undefined;
  readonly rounded: number;
  readonly value: number;
};

type Counted = { readonly isComplete: boolean; readonly points: number; readonly row: GradeRow };

const countRow = (stage: PudStage, row: GradeRow, marks: Marks): Counted => {
  const points = markFields(stage, row).map((field) => {
    const mark = marks[field.key];
    return mark === undefined ? undefined : pointsOf(field, mark);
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

const hasMarks = (stage: PudStage, rows: readonly GradeRow[], marks: Marks): boolean =>
  rows.flatMap((row) => markFields(stage, row)).some(({ key }) => marks[key] !== undefined);

type Settled = Pick<CalculatedGrade, "examNeededBelow" | "value">;

/** The least accumulated grade that is enough: 3,5 where it is rounded to the 4 the syllabus asks for. */
const leastFor = (
  { rounding_mode }: PudStage,
  { skip_from, skip_rounded }: NonNullable<PudStage["optional_exam"]>,
): number =>
  skip_rounded && ROUND[rounding_mode](skip_from - 0.5) >= skip_from ? skip_from - 0.5 : skip_from;

/** What the accumulated grade becomes when the student does not go to the optional exam. */
const skipExam = (stage: PudStage, value: number): Settled => {
  const { optional_exam: exam } = stage;
  if (exam === undefined) {
    return { examNeededBelow: undefined, value };
  }
  const compared = exam.skip_rounded ? ROUND[stage.rounding_mode](value) : value;
  return compared >= exam.skip_from - EPS
    ? { examNeededBelow: undefined, value: exam.skip_grade ?? value }
    : { examNeededBelow: leastFor(stage, exam), value };
};

/** `undefined` until there is at least one mark. Empty fields count as zeros and leave the grade incomplete. */
export const calculateGrade = (
  stage: PudStage,
  isExamTaken: boolean,
  marks: Marks,
): CalculatedGrade | undefined => {
  const rows = gradeRows(stage, isExamTaken);
  if (!hasMarks(stage, rows, marks)) {
    return undefined;
  }
  const counted = rows.map((row) => countRow(stage, row, marks));
  const isComplete = counted.every((work) => work.isComplete);
  const failed = lowestFailed(counted);
  const sum = counted.reduce((total, { points }) => total + points, 0);
  const value = cleaned(Math.min(TOP, sum));
  const settled =
    isComplete && !isExamTaken ? skipExam(stage, value) : { examNeededBelow: undefined, value };
  return {
    ...settled,
    failed: failed?.row,
    isComplete,
    rounded: ROUND[stage.rounding_mode](settled.value),
  };
};
