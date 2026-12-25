import type { ModuleSpan, PudElement, PudPage, PudStage, PudWhen } from "./pud.ts";

import { dayMonth as dayMonthText } from "./dates.ts";

/** How a stage of a syllabus is graded: its formula, its works with their real weights and times. */

/** `0.105` → `10,5 %`: one decimal at most, a non-breaking space before the sign. */
export const formatWeight = (weight: number): string =>
  `${(Math.round(weight * 1000) / 10).toLocaleString("ru-RU")}\u{A0}%`;

/** `0.105` → `0,105`, `7.5` → `7,5`. */
export const decimal = (value: number): string => String(value).replace(".", ",");

const EPS = 1e-9;

const EXAM = "Экзамен";
/** «1 семестр»: a semester is two modules. */
export const semesterLabel = ({ modules }: PudStage): string =>
  `${String(Math.ceil(modules[1] / 2))} семестр`;

export const stageKey = ({ modules }: PudStage): string => modules.join("-");

/** The stage to open in this module: the last one that has begun, else the first. */
export const currentStage = (stages: readonly PudStage[], module: number | undefined): number =>
  Math.max(
    0,
    stages.findLastIndex(({ modules }) => module !== undefined && modules[0] <= module),
  );

/** The day never parts from its month in a narrow column. */
const dayMonth = (iso: string): string => dayMonthText(iso).replace(" ", "\u{A0}");

/** «21–30 декабря», «1 сентября – 20 декабря». */
const dateRange = (from: string, to: string): string => {
  if (from === to) {
    return dayMonth(from);
  }
  return from.slice(0, 7) === to.slice(0, 7)
    ? `${String(Number(from.slice(8)))}–${dayMonth(to)}`
    : `${dayMonth(from)} – ${dayMonth(to)}`;
};

/** Two modules of one semester are named by it. */
const modulesText = ([first, last]: ModuleSpan): string => {
  if (first === last) {
    return `модуль ${String(first)}`;
  }
  return first % 2 === 1 && last === first + 1
    ? "в течение семестра"
    : `модули ${String(first)}–${String(last)}`;
};

/** Announced dates as they are, the rest by the module: a guessed date would be read as a real one. */
export const whenLabel = (when: PudWhen): string => {
  if ("date" in when) {
    return when.time === undefined ? dayMonth(when.date) : `${dayMonth(when.date)}, ${when.time}`;
  }
  if ("dates" in when) {
    return dateRange(...when.dates);
  }
  if ("deadline" in when) {
    return `до ${dayMonth(when.deadline)}`;
  }
  if ("modules" in when) {
    return modulesText(when.modules);
  }
  return "session" in when
    ? `сессия модуля ${String(when.session)}`
    : `конец модуля ${String(when.end_of)}`;
};

/** Averaged works weigh the same; when all of them have dates, the dates of the whole say nothing new. */
type RowPart = { readonly name: string; readonly weight: number; readonly when: string };
export type GradeRow = RowPart & {
  readonly isExam: boolean;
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
  const text = (when: PudWhen | undefined): string => (when === undefined ? "" : whenLabel(when));
  const rows = elements.map((element): GradeRow => {
    const { name, note, parts } = element;
    const weight = element.weight * share;
    const isDatedByParts = parts.length > 0 && parts.every((part) => part.when !== undefined);
    return {
      isExam: name.startsWith(EXAM),
      name,
      note,
      parts: parts.map((part) => ({
        name: part.name,
        weight: weight / parts.length,
        when: text(part.when),
      })),
      threshold: thresholdOf(element),
      weight,
      when: isDatedByParts ? "" : text(element.when),
    };
  });
  return [
    ...(share > EPS ? rows : []),
    ...(exam !== undefined && isExamTaken
      ? [
          {
            isExam: true,
            name: EXAM,
            note: undefined,
            parts: [],
            threshold: undefined,
            weight: exam.weight,
            when: text(exam.when),
          },
        ]
      : []),
  ];
};

export type Term = {
  readonly isBlocking: boolean;
  readonly name: string;
  readonly weight: number;
};
export type GradeFormula = {
  /** What is written before and after the sum of the works: `0,3 · (` and `)`. */
  readonly around: readonly [string, string];
  readonly exam: Term | undefined;
  readonly isWrapped: boolean;
  readonly works: readonly Term[];
};

const NOTHING_AROUND = ["", ""] as const;

/** The works before an optional exam stand in brackets with their share; a fixed grade is given for reaching a mark. */
const aroundWorks = (
  exam: NonNullable<PudStage["optional_exam"]>,
  isExamTaken: boolean,
): GradeFormula["around"] => {
  if (isExamTaken) {
    return [`${decimal(Number((1 - exam.weight).toFixed(6)))} · (`, ")"];
  }
  return exam.skip_grade === undefined
    ? ["1 · (", ")"]
    : [`${decimal(exam.skip_grade)}, если `, ` ≥ ${decimal(exam.skip_from)}`];
};

/** The right side of the formula of the grade, in the order of the syllabus. */
export const gradeFormula = (
  { elements, optional_exam: exam, wrap }: PudStage,
  isExamTaken: boolean,
): GradeFormula => {
  const works = elements.map(({ blocking, name, weight }) => ({
    isBlocking: blocking,
    name,
    weight,
  }));
  const examTerm =
    exam !== undefined && isExamTaken
      ? { isBlocking: false, name: EXAM, weight: exam.weight }
      : undefined;
  // An exam that replaces the works leaves nothing to put in brackets.
  if (exam === undefined || exam.weight >= 1 - EPS) {
    return {
      around: NOTHING_AROUND,
      exam: undefined,
      isWrapped: wrap && examTerm === undefined,
      works: examTerm === undefined ? works : [examTerm],
    };
  }
  return { around: aroundWorks(exam, isExamTaken), exam: examTerm, isWrapped: wrap, works };
};

const termText = ({ name, weight }: Term): string => `${decimal(weight)} · ${name}`;

/** «0,3 · (0,5 · КР-1 + 0,5 · ДЗ) + 0,7 · Экзамен», for screen readers. */
export const formulaText = ({ around, exam, works }: GradeFormula): string =>
  [
    `${around[0]}${works.map((term) => termText(term)).join(" + ")}${around[1]}`,
    ...(exam === undefined ? [] : [termText(exam)]),
  ].join(" + ");

const ROUNDING = {
  arithmetic: "Арифметическое",
  floor: "Вниз, дробная часть отбрасывается",
  floor_below_4: "Ниже 4,0 вниз, от 4,0 арифметическое",
};

/** HSE rounds arithmetically when a syllabus does not say how (`/legal/popatkus/#p_14`). */
export const roundingLabel = ({ rounding = "arithmetic" }: PudStage): string => ROUNDING[rounding];

/** How the course grade follows from the semesters. */
export const courseGrade = ({ final, grading }: PudPage): string | undefined => {
  const last = grading.at(-1);
  if (final === undefined || last === undefined) {
    return undefined;
  }
  return final === "last"
    ? `Оценка за ${semesterLabel(last)}`
    : "Среднее двух семестров, округляется в пользу студента";
};
