/**
How each kind of sheet is read. Columns are found by their headings, never by their letters: the groups order them
differently, and a new homework or quiz gets a column of its own.
*/
export type ElementLayout = {
  /** Name of the element in the syllabus. */
  readonly element: string;
  /** The heading of the mark itself. A sheet without it is not read. */
  readonly total?: RegExp;
  /** The heading of the column with 1 for those who take this exam: only they have the mark, even a zero. */
  readonly taken?: RegExp;
  /** Headings of the works inside; the first group is the number of the work, which follows the prefix in its name. */
  readonly parts?: { readonly heading: RegExp; readonly prefix: string };
};

export type Layout = {
  readonly course: string;
  readonly elements: readonly ElementLayout[];
};

export const LAYOUTS = {
  algebra_totals: {
    course: "algebra",
    elements: [
      { element: "КР-1", total: /^КР ?-?1$/iu },
      { element: "ИДЗ", parts: { heading: /^ИДЗ ?-?(\d+)$/iu, prefix: "ИДЗ-" } },
      {
        element: "Семинары",
        total: /^Семинары итог/iu,
        parts: { heading: /^Семинары (\d) модуль$/iu, prefix: "Модуль " },
      },
      { element: "Экзамен", total: /^Экзамен$/iu },
    ],
  },
  calculus_group: {
    course: "calculus",
    elements: [
      { element: "ДЗ", total: /^ДЗ$/iu, parts: { heading: /^ДЗ ?-?(\d+)$/iu, prefix: "ДЗ-" } },
      {
        element: "Quiz",
        total: /^Квизы$/iu,
        parts: { heading: /^Квиз ?-?(\d+)$/iu, prefix: "Quiz-" },
      },
      {
        element: "Доп. листки",
        total: /^Доп\.? листы$/iu,
        parts: { heading: /^Доп\.? лист ?-?(\d+)$/iu, prefix: "Листок " },
      },
      { element: "КР-1", total: /^КР ?-?1$/iu },
      { element: "КР-2", total: /^КР ?-?2$/iu },
      { element: "Коллоквиум", total: /^Коллок/iu },
      { element: "Активность на семинарах", total: /^Бонус$/iu },
    ],
  },
  discrete_totals: {
    course: "discrete",
    elements: [
      { element: "КР-1", total: /^КР ?-?1$/iu },
      { element: "КР-2", total: /^КР ?-?2$/iu },
      { element: "ДЗ", total: /^ДЗ ?2$/iu },
      { element: "Экзамен", taken: /^Студент СДАЕТ экзамен$/iu, total: /^ИК ?2$/iu },
    ],
  },
  intro_se_group: {
    course: "intro-se",
    elements: [
      { element: "ДЗ-1", total: /^ДЗ ?-?1 \(оценка\)$/iu },
      { element: "ДЗ-2", total: /^ДЗ ?-?2 \(оценка\)$/iu },
      { element: "Экзамен", total: /^Экзамен$/iu },
    ],
  },
} as const satisfies Record<string, Layout>;

export type SheetKind = keyof typeof LAYOUTS;

export function isSheetKind(value: string): value is SheetKind {
  return Object.hasOwn(LAYOUTS, value);
}
