import type { PudElement, PudStage } from "./pud.ts";

/** How a stage of a syllabus is graded: its formula, its works with their real weights and times. */

/** `0.105` → `10,5 %`: one decimal at most, a non-breaking space before the sign. */
export const formatWeight = (weight: number): string =>
  `${(Math.round(weight * 1000) / 10).toLocaleString("ru-RU")}\u{A0}%`;

/** `0.105` → `0,105`, `7.5` → `7,5`. */
const decimal = (value: number): string => String(value).replace(".", ",");

const EPS = 1e-11;

/** Cut, not rounded: 6.496 shown as 6,50 would seem to become 7. */
export const cutTo = (value: number, digits: 1 | 2): number => {
  const scale = 10 ** digits;
  return Math.floor((value + EPS) * scale) / scale;
};
const cut = (value: number, digits: 1 | 2): string =>
  cutTo(value, digits).toFixed(digits).replace(".", ",");

/** `6.95` → `6,9`, `10` → `10,0`. */
export const formatMark = (mark: number): string => cut(mark, 1);

/** A sum that is still to be rounded to a grade, and the points it is made of: `6.499` → `6,49`, `6.5` → `6,50`. */
export const formatTotal = (sum: number): string => cut(sum, 2);

/** The mark in its field: `0` → `0`, `8` → `8,0`, and hundredths are shown when there are any, `8.25` → `8,25`. */
export const formatFieldMark = (mark: number): string =>
  mark === 0 ? "0" : cut(mark, 2).replace(/0$/u, "");

const EXAM = "Экзамен";
/** «1 семестр»: a semester is two modules. */
export const semesterLabel = ({ modules }: PudStage): string =>
  `${String(Math.ceil(modules[1] / 2))} семестр`;

export const stageKey = ({ modules }: Pick<PudStage, "modules">): string => modules.join("-");

/** The stage to open in this module: the last one that has begun, else the first. */
export const currentStage = (stages: readonly PudStage[], module: number | undefined): number =>
  Math.max(
    0,
    stages.findLastIndex(({ modules }) => module !== undefined && modules[0] <= module),
  );

/** Averaged works weigh the same; when all of them have dates, the dates of the whole say nothing new. */
type RowPart = { readonly name: string; readonly weight: number; readonly when: string };
export type GradeRow = RowPart & {
  readonly inputMax?: number | undefined;
  readonly isExam: boolean;
  /** Under the threshold its mark is the whole grade. */
  readonly isGradeWhenFailed: boolean;
  /** Its marks are rounded to whole numbers before they are weighed. */
  readonly isRounded: boolean;
  readonly note: string | undefined;
  readonly parts: readonly RowPart[];
  /** The least mark of a blocking work, out of 10. */
  readonly threshold: number | undefined;
};

/** `3` → `3,0`: a threshold always has one decimal. */
export const thresholdText = (value: number): string => value.toFixed(1).replace(".", ",");

const thresholdOf = ({ blocking, threshold }: PudElement): number | undefined =>
  blocking && threshold !== undefined ? Math.round(threshold * 100) / 10 : undefined;

/** The works that make the grade, each with its share of the grade itself. */
export const gradeRows = (
  { elements, optional_exam: exam }: PudStage,
  isExamTaken: boolean,
): readonly GradeRow[] => {
  const share = exam !== undefined && isExamTaken ? 1 - exam.weight : 1;
  const rows = elements.map((element): GradeRow => {
    const { name, note, parts } = element;
    const weight = element.weight * share;
    const isDatedByParts = parts.length > 0 && parts.every((part) => part.when !== undefined);
    return {
      inputMax: element.input_max,
      isExam: name.startsWith(EXAM),
      isGradeWhenFailed: element.fail_is_grade,
      isRounded: element.rounded,
      name,
      note,
      parts: parts.map((part) => ({
        name: part.name,
        weight: weight / parts.length,
        when: part.when ?? "",
      })),
      threshold: thresholdOf(element),
      weight,
      when: isDatedByParts ? "" : (element.when ?? ""),
    };
  });
  return [
    ...(share > EPS ? rows : []),
    ...(exam !== undefined && isExamTaken
      ? [
          {
            inputMax: exam.input_max,
            isExam: true,
            isGradeWhenFailed: false,
            isRounded: false,
            name: EXAM,
            note: undefined,
            parts: [],
            threshold: undefined,
            weight: exam.weight,
            when: exam.when,
          },
        ]
      : []),
  ];
};

export type Term = {
  readonly isBlocking: boolean;
  readonly name: string;
  /** Decimal or percentage coefficient, as written in the formula. */
  readonly weight: string;
};
export type GradeFormula = {
  /** What is written before and after the sum of the works: `0,3 · (` and `)`. */
  readonly around: readonly [string, string];
  readonly exam: Term | undefined;
  readonly works: readonly Term[];
};

const NOTHING_AROUND = ["", ""] as const;

/** With an optional exam the works stand in brackets with their share. Without it they are the grade, or bring a fixed one. */
const aroundWorks = (
  exam: NonNullable<PudStage["optional_exam"]>,
  isExamTaken: boolean,
): GradeFormula["around"] => {
  if (isExamTaken) {
    return [`${decimal(Number((1 - exam.weight).toFixed(6)))} · (`, ")"];
  }
  return exam.skip_grade === undefined
    ? NOTHING_AROUND
    : [`${decimal(exam.skip_grade)}, если `, ` ≥ ${decimal(exam.skip_from)}`];
};

/** The right side of the formula of the grade, in the order of the syllabus. */
export const gradeFormula = (
  { elements, in_points: isInPoints, optional_exam: exam }: PudStage,
  isExamTaken: boolean,
): GradeFormula => {
  const works = elements.map(({ blocking, name, weight }) => ({
    isBlocking: blocking,
    name,
    weight: isInPoints ? formatWeight(weight) : decimal(weight),
  }));
  if (exam === undefined) {
    return { around: NOTHING_AROUND, exam: undefined, works };
  }
  const examTerm = isExamTaken
    ? { isBlocking: false, name: EXAM, weight: decimal(exam.weight) }
    : undefined;
  // An exam that replaces the works leaves nothing to put in brackets.
  return examTerm !== undefined && exam.weight >= 1 - EPS
    ? { around: NOTHING_AROUND, exam: undefined, works: [examTerm] }
    : { around: aroundWorks(exam, isExamTaken), exam: examTerm, works };
};

const termText = ({ name, weight }: Term): string => `${weight} · ${name}`;

/** «0,3 · (0,5 · КР-1 + 0,5 · ДЗ) + 0,7 · Экзамен», for screen readers. */
export const formulaText = ({ around, exam, works }: GradeFormula): string =>
  [
    `${around[0]}${works.map((term) => termText(term)).join(" + ")}${around[1]}`,
    ...(exam === undefined ? [] : [termText(exam)]),
  ].join(" + ");
