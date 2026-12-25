import type { Curriculum } from "./curriculum.ts";
import type { ModuleSpan, PudElement, PudPage, PudStage, PudWhen } from "./pud.ts";

import { addDays, dayMonth as dayMonthText } from "./dates.ts";

/** How a stage of a syllabus is graded: its formula, its works with their real weights and dates. */

/** `0.105` → `10,5 %`: one decimal at most, a non-breaking space before the sign. */
export const formatWeight = (weight: number): string =>
  `${(Math.round(weight * 1000) / 10).toLocaleString("ru-RU")}\u{A0}%`;

/** `0.105` → `0,105`, `7.5` → `7,5`. */
export const decimal = (value: number): string => String(value).replace(".", ",");

const EPS = 1e-9;

const EXAM = "Экзамен";
const ACCUMULATED = "НК";
const GRADE = "Оценка";

/** «1 семестр»: a semester is two modules. */
export const semesterLabel = ({ modules }: PudStage): string =>
  `${String(Math.ceil(modules[1] / 2))} семестр`;

export const stageKey = ({ modules }: PudStage): string => modules.join("-");

type Spans = Curriculum["moduleSpans"];

/** The stage to open: the one under way today, by the end of its last session; after them all the last. */
export const currentStage = (
  stages: readonly PudStage[],
  spans: Spans | undefined,
  today: string,
): number => {
  const at = stages.findIndex(({ modules }) => {
    const end = spans?.find((span) => span.module === modules[1])?.to;
    return end === undefined || today <= end;
  });
  return at === -1 ? stages.length - 1 : at;
};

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

const modulesText = ([first, last]: ModuleSpan): string =>
  first === last ? `модуль ${String(first)}` : `модули ${String(first)}–${String(last)}`;

/** Works «before the session» take place in its last ten days of classes. */
const BEFORE_SESSION_DAYS = 10;

const spanLabel = (
  when: Exclude<PudWhen, { date: string } | { dates: unknown } | { deadline: string }>,
  spans: Spans | undefined,
): string => {
  const find = (module: number) => spans?.find((span) => span.module === module);
  if ("modules" in when) {
    const [first, last] = [find(when.modules[0]), find(when.modules[1])];
    return first === undefined || last === undefined
      ? modulesText(when.modules)
      : dateRange(first.from, last.study_to);
  }
  if ("session" in when) {
    const span = find(when.session);
    return span === undefined
      ? `сессия модуля ${String(when.session)}`
      : dateRange(addDays(span.study_to, 1), span.to);
  }
  if ("before_session" in when) {
    const span = find(when.before_session);
    return span === undefined
      ? `последние ${String(BEFORE_SESSION_DAYS)} дней перед сессией модуля ${String(when.before_session)}`
      : dateRange(addDays(span.study_to, 1 - BEFORE_SESSION_DAYS), span.study_to);
  }
  const span = find(when.end_of);
  return span === undefined
    ? `конец модуля ${String(when.end_of)}`
    : `конец модуля, до ${dayMonth(span.study_to)}`;
};

/** Modules and sessions become dates of the study plan; without the plan they stay modules. */
export const whenLabel = (when: PudWhen, spans: Spans | undefined): string => {
  if ("date" in when) {
    return when.time === undefined ? dayMonth(when.date) : `${dayMonth(when.date)}, ${when.time}`;
  }
  if ("dates" in when) {
    return dateRange(...when.dates);
  }
  return "deadline" in when ? `до ${dayMonth(when.deadline)}` : spanLabel(when, spans);
};

const elementWhen = ({ parts, when }: PudElement, spans: Spans | undefined): string => {
  const own = when === undefined ? parts.map((part) => part.when) : [when];
  const labels = own.filter((item) => item !== undefined).map((item) => whenLabel(item, spans));
  return [...new Set(labels)].join(", ");
};

/** «среднее двух работ» */
const COUNTS = ["двух", "трех", "четырех", "пяти", "шести", "семи", "восьми"];
const elementNote = ({ note, parts }: PudElement): string | undefined => {
  const count = COUNTS[parts.length - 2];
  return note ?? (count === undefined ? undefined : `среднее ${count} работ`);
};

export type GradeRow = {
  readonly name: string;
  readonly note: string | undefined;
  /** The least mark of a blocking work, out of 10. */
  readonly threshold: number | undefined;
  /** The share in the grade itself. */
  readonly weight: number;
  readonly when: string;
};

const thresholdOf = ({ blocking, threshold }: PudElement): number | undefined =>
  blocking && threshold !== undefined ? Math.round(threshold * 100) / 10 : undefined;

/** The works that make the grade; with an optional exam НК is opened up, its works get their share of the grade. */
export const gradeRows = (
  { elements, optional_exam: exam }: PudStage,
  isExamTaken: boolean,
  spans: Spans | undefined,
): readonly GradeRow[] => {
  const share = exam !== undefined && isExamTaken ? 1 - exam.weight : 1;
  const rows = elements.map((element) => ({
    name: element.name,
    note: elementNote(element),
    threshold: thresholdOf(element),
    weight: element.weight * share,
    when: elementWhen(element, spans),
  }));
  return [
    ...(share > EPS ? rows : []),
    ...(exam !== undefined && isExamTaken
      ? [
          {
            name: EXAM,
            note: undefined,
            threshold: undefined,
            weight: exam.weight,
            when: whenLabel(exam.when, spans),
          },
        ]
      : []),
  ];
};

export type Term = {
  readonly isBlocking: boolean;
  /** A work, НК, or a fixed grade. */
  readonly name: string;
  /** Not written when the term is the whole grade. */
  readonly weight: number | undefined;
};
export type GradeFormula = { readonly name: string; readonly terms: readonly Term[] };

const plain = (name: string, weight?: number): Term => ({ isBlocking: false, name, weight });

/** The formulas in the order they are counted: НК first, if the grade needs it. */
export const gradeFormulas = (
  { elements, optional_exam: exam }: PudStage,
  isExamTaken: boolean,
): readonly GradeFormula[] => {
  const sum = elements.map(({ blocking, name, weight }) => ({
    isBlocking: blocking,
    name,
    weight,
  }));
  if (exam === undefined) {
    return [{ name: GRADE, terms: sum }];
  }
  if (exam.weight >= 1 - EPS) {
    return [{ name: GRADE, terms: isExamTaken ? [plain(EXAM)] : sum }];
  }
  const skipped = exam.skip_grade === undefined ? ACCUMULATED : String(exam.skip_grade);
  return [
    { name: ACCUMULATED, terms: sum },
    {
      name: GRADE,
      terms: isExamTaken
        ? [plain(ACCUMULATED, Number((1 - exam.weight).toFixed(6))), plain(EXAM, exam.weight)]
        : [plain(skipped)],
    },
  ];
};

/** «Оценка = 0,3·НК + 0,7·Экзамен», for screen readers. */
export const formulaText = ({ name, terms }: GradeFormula): string =>
  `${name} = ${terms
    .map((term) => (term.weight === undefined ? term.name : `${decimal(term.weight)}·${term.name}`))
    .join(" + ")}`;

/** Who may skip the exam; `undefined` when nobody may. */
export const skipCondition = ({ optional_exam: exam }: PudStage): string | undefined => {
  if (exam === undefined) {
    return undefined;
  }
  const isWhole = exam.weight >= 1 - EPS;
  const grade = isWhole ? "оценка без него" : ACCUMULATED;
  const rounded = exam.skip_rounded ? " после округления" : "";
  const condition = `Экзамен можно не сдавать, если ${grade}${rounded} не ниже ${decimal(exam.skip_from)}.`;
  return isWhole ? condition : `НК — накопленная оценка. ${condition}`;
};

const ROUNDING = {
  arithmetic: "Арифметическое",
  floor: "Вниз, дробная часть отбрасывается",
  floor_below_4: "Ниже 4 вниз, от 4 арифметическое",
};

/** HSE rounds arithmetically when a syllabus does not say how (`/legal/popatkus/#p_14`). */
export const roundingLabel = ({ rounding = "arithmetic" }: PudStage): string => ROUNDING[rounding];

/** Extra credit: the weights add up to more than the whole grade. */
export const extraWeight = ({ elements }: PudStage): number | undefined => {
  const total = elements.reduce((sum, { weight }) => sum + weight, 0);
  return total > 1 + EPS ? total : undefined;
};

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
