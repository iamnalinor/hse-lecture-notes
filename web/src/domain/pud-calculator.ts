import type { PudStage } from "./pud.ts";

import { type GradeRow, gradeRows } from "./pud-grading.ts";

/** The grade of a stage from the marks a student sets. */

/** Above the noise of binary fractions, below any digit of a mark. */
const EPS = 1e-11;
const TOP = 10;

/** The marks set so far, by `markKey`. */
export type Marks = Readonly<Partial<Record<string, number>>>;

/** A field of the calculator: a work, or a part of a work that is averaged from parts. */
export type MarkField = {
  readonly key: string;
  readonly inputMax: number;
  readonly isRounded: boolean;
  /** Out of 10, or the points the work brings when the syllabus counts in points. */
  readonly max: number;
  readonly weight: number;
};

export const markKey = (work: string, part?: string): string =>
  part === undefined ? work : `${work}/${part}`;

const roundHalfUp = (value: number): number => Math.floor(value + 0.5 + EPS);

/** Drops the noise of binary fractions and nothing more. */
const cleaned = (value: number): number => Math.round(value * 1e12) / 1e12;

export const markFields = (stage: PudStage, row: GradeRow): readonly MarkField[] => {
  const field = (key: string, weight: number): MarkField => {
    const max = stage.in_points ? cleaned(weight * TOP) : TOP;
    return {
      key,
      weight,
      max,
      inputMax: Math.min(row.inputMax ?? max, max),
      isRounded: row.isRounded,
    };
  };
  return row.parts.length === 0
    ? [field(markKey(row.name), row.weight)]
    : row.parts.map((part) => field(markKey(row.name, part.name), part.weight));
};

/** Rounds a raw mark when the syllabus rounds the work itself. */
export const settledMark = (isRounded: boolean, mark: number): number =>
  isRounded ? roundHalfUp(mark) : mark;

export const fieldMark = (field: MarkField, marks: Marks): number | undefined => {
  const mark = marks[field.key];
  if (mark === undefined) {
    return undefined;
  }
  const taken = Math.max(0, Math.min(field.inputMax, mark));
  // A mark kept from before or taken from a sheet may be a fraction: the calculator shows what counts.
  return settledMark(field.isRounded, taken);
};

/** `7,5` → 7.5, `7,` → 7; `undefined` for an empty field. */
export const parseMark = (text: string): number | undefined =>
  text === "" ? undefined : Number(text.replace(",", "."));

type Digits = readonly [whole: string, decimals: string];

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
after it (`99` → `9,9`, `825` → `8,25`). Up to hundredths. `undefined` for a text that is not a mark up to the maximum,
and for a fraction where only whole marks are given.
*/
export const typeMark = (text: string, max: number, isWhole = false): string | undefined => {
  const typed = text.trim();
  if (typed === "") {
    return "";
  }
  const digits = typedDigits(typed, max);
  if (digits === undefined) {
    return undefined;
  }
  const [whole, decimals] = digits;
  const hasComma = decimals !== "" || /[.,]/u.test(typed);
  if (isWhole && hasComma) {
    return undefined;
  }
  const shown = hasComma ? `${whole},${decimals.slice(0, 2)}` : whole;
  return (parseMark(shown) ?? 0) <= max + EPS ? shown : undefined;
};

const ROUND: Readonly<Record<PudStage["rounding_mode"], (value: number) => number>> = {
  arithmetic: roundHalfUp,
  floor: (value) => Math.floor(value + EPS),
  floor_below_4: (value) => (value < 4 - EPS ? Math.floor(value + EPS) : roundHalfUp(value)),
};

/** What an already-settled mark adds to the grade. */
export const pointsOf = (
  { max, weight }: Pick<MarkField, "max" | "weight">,
  mark: number,
): number => cleaned((weight * TOP * mark) / max);

export type CalculatedGrade = {
  /**
  The sum is not the grade: a blocking work is under its threshold (an empty one is too: it counts as a zero), or the
  exam cannot be skipped with it.
  */
  readonly isFailed: boolean;
  readonly rounded: number;
  /** The sum, or the mark that replaces it when a failed work is the whole grade. */
  readonly value: number;
};

/** What the marks of these works add to the grade. */
export const sumPoints = (stage: PudStage, rows: readonly GradeRow[], marks: Marks): number =>
  cleaned(
    rows
      .flatMap((row) => markFields(stage, row))
      .reduce((sum, field) => sum + pointsOf(field, fieldMark(field, marks) ?? 0), 0),
  );

/** The sum as the teacher's sheet has it. Works with a bonus may add up to more than the top. */
const settledSum = (stage: PudStage, points: number): number =>
  Math.min(
    TOP,
    stage.sum_rounded_up ? Math.ceil(cleaned(points) * 100 - 1e-9) / 100 : cleaned(points),
  );

/** The marks as a grade. */
export const totalPoints = (stage: PudStage, rows: readonly GradeRow[], marks: Marks): number =>
  settledSum(stage, sumPoints(stage, rows, marks));

/** `undefined` takes the mark back: its key goes too. */
export const withMark = (marks: Marks, key: string, mark: number | undefined): Marks => {
  return mark === undefined
    ? Object.fromEntries(Object.entries(marks).filter(([other]) => other !== key))
    : { ...marks, [key]: mark };
};

type Counted = { readonly points: number; readonly row: GradeRow };

const countRow = (stage: PudStage, row: GradeRow, marks: Marks): Counted => ({
  points: sumPoints(stage, [row], marks),
  row,
});

/** The mark of a whole work out of 10. */
const markOf = ({ points, row }: Counted): number => cleaned(points / row.weight);

const isUnderThreshold = (work: Counted): boolean =>
  work.row.threshold !== undefined && markOf(work) < work.row.threshold - EPS;

const hasMarks = (stage: PudStage, rows: readonly GradeRow[], marks: Marks): boolean =>
  rows.flatMap((row) => markFields(stage, row)).some(({ key }) => marks[key] !== undefined);

const isMissed = (stage: PudStage, row: GradeRow, marks: Marks): boolean =>
  markFields(stage, row).some(({ key }) => marks[key] === undefined);

type Settled = Pick<CalculatedGrade, "isFailed" | "value">;

/** What the accumulated grade becomes when the student does not go to the optional exam. */
const skipExam = (stage: PudStage, value: number, hasMissed: boolean): Settled => {
  const { optional_exam: exam } = stage;
  if (exam === undefined) {
    return { isFailed: false, value };
  }
  const compared = exam.skip_rounded ? ROUND[stage.rounding_mode](value) : value;
  const isExamDue = hasMissed && exam.skip_needs_all;
  return !isExamDue && compared >= exam.skip_from - EPS
    ? { isFailed: false, value: exam.skip_grade ?? value }
    : { isFailed: true, value };
};

/** `undefined` until there is at least one mark. Empty fields count as zeros. */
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
  const value = totalPoints(stage, rows, marks);
  const failedGrades = counted
    .filter(
      (work) =>
        work.row.isGradeWhenFailed && isUnderThreshold(work) && !isMissed(stage, work.row, marks),
    )
    .map((work) => markOf(work));
  if (failedGrades.length > 0) {
    const mark = Math.min(...failedGrades);
    return { isFailed: true, rounded: ROUND[stage.rounding_mode](mark), value: mark };
  }
  const hasMissed = rows.some((row) => isMissed(stage, row, marks));
  const settled = isExamTaken ? { isFailed: false, value } : skipExam(stage, value, hasMissed);
  return {
    isFailed: settled.isFailed || counted.some((work) => isUnderThreshold(work)),
    rounded: ROUND[stage.rounding_mode](settled.value),
    value: settled.value,
  };
};
