import type { CourseMarks, ElementMark, PartMark } from "./marks";

/**
What the site shows of the marks: the courses in order, their elements, the notes next to them and the marks the
calculator starts with. The site only draws the answer, so a rule changes here without a release of the site.
*/
type ElementRule = {
  /** Name of the element in `content/pud/<course>.yaml`. */
  readonly name: string;
  readonly note?: string;
  /** The syllabus averages the element from works: the calculator has a field for each of them. */
  readonly byParts?: true;
  /** An exam one may skip: shown, and checked in the calculator, only with a mark. */
  readonly optional?: true;
};

type CourseRule = {
  /** Id of the syllabus. */
  readonly id: string;
  readonly title: string;
  /** The modules of the stage of the syllabus the marks belong to. */
  readonly modules: readonly [number, number];
  readonly elements: readonly ElementRule[];
  readonly note?: string;
  /** The marks are too rough to add up to a grade. */
  readonly noTotal?: true;
};

const EXAM = "Экзамен";

export const COURSES: readonly CourseRule[] = [
  {
    elements: [
      { name: "КР-1" },
      { byParts: true, name: "ИДЗ" },
      { name: "Семинары", note: "Среднее за модули преподаватель округляет до целого." },
      { name: EXAM },
    ],
    id: "algebra",
    modules: [1, 2],
    title: "Алгебра",
  },
  {
    elements: [
      { name: "ДЗ" },
      { name: "Quiz" },
      { name: "Доп. листки" },
      { name: "КР-1" },
      { name: "Коллоквиум" },
      { name: "КР-2" },
      { name: "Активность на семинарах" },
    ],
    id: "calculus",
    modules: [1, 2],
    title: "Математический анализ",
  },
  {
    elements: [{ name: "КР-1" }, { name: "КР-2" }, { name: "ДЗ" }, { name: EXAM, optional: true }],
    id: "discrete",
    modules: [1, 2],
    title: "Дискретная математика",
  },
  {
    elements: [{ name: "ДЗ-1" }, { name: "ДЗ-2" }, { name: EXAM }],
    id: "intro-se",
    modules: [1, 2],
    title: "Введение в программную инженерию",
  },
  {
    elements: [
      {
        name: "ДЗ",
        note: "Баллы за решенные задачи контестов. Если не знаем, успел ли ты до дедлайна, показываем границы.",
      },
      {
        name: "Защита ДЗ",
        note: "Видим, какие контесты защищены, но не оценку за защиту: считаем ее полной, а задачи с RJ не засчитываем.",
      },
    ],
    id: "aiya",
    modules: [2, 3],
    note: "Это наше предположение по статусам задач в контестах, а не оценки преподавателя.",
    noTotal: true,
    title: "Алгоритмы и алгоритмические языки",
  },
];

export type StoredCourse = { readonly marks: CourseMarks; readonly updatedAt: number };

type ShownElement = ElementMark & { readonly name: string; readonly note?: string };

type ShownCourse = {
  readonly id: string;
  readonly title: string;
  readonly note?: string;
  readonly updatedAt: number;
  readonly elements: readonly ShownElement[];
  /** The site adds the marks up by the formula of the syllabus. */
  readonly hasTotal: boolean;
  readonly calculator: {
    readonly modules: readonly [number, number];
    readonly isExamTaken: boolean;
    /** By element, or by `element/part`. Of a range the lower bound, of a guess nothing: a promise that will not shrink. */
    readonly marks: Readonly<Record<string, number>>;
  };
};

function showElement({ name, note }: ElementRule, mark: ElementMark | undefined): ShownElement {
  return { ...mark, name, ...(note !== undefined && { note }) };
}

const markOf = (work: ElementMark | PartMark): number | undefined =>
  "low" in work ? work.low : undefined;

function calculatorMarks(
  rules: readonly ElementRule[],
  marks: CourseMarks,
): Readonly<Record<string, number>> {
  const fields = rules.flatMap(({ byParts, name }) => {
    const mark = marks[name];
    if (mark === undefined || mark.guessed === true) {
      return [];
    }
    return byParts === true
      ? (mark.parts ?? []).map((part) => [`${name}/${part.name}`, markOf(part)] as const)
      : [[name, markOf(mark)] as const];
  });
  return Object.fromEntries(
    fields.filter((field): field is [string, number] => field[1] !== undefined),
  );
}

export function showCourses(stored: ReadonlyMap<string, StoredCourse>): ShownCourse[] {
  const courses: ShownCourse[] = [];
  for (const { elements, id, modules, note, noTotal, title } of COURSES) {
    const course = stored.get(id);
    if (course === undefined) {
      continue;
    }
    const { marks, updatedAt } = course;
    const shown = elements.filter(
      ({ name, optional }) => optional !== true || marks[name] !== undefined,
    );
    courses.push({
      calculator: {
        isExamTaken: shown.some(({ optional }) => optional === true),
        marks: calculatorMarks(shown, marks),
        modules,
      },
      elements: shown.map((rule) => showElement(rule, marks[rule.name])),
      hasTotal: noTotal !== true,
      id,
      ...(note !== undefined && { note }),
      title,
      updatedAt,
    });
  }
  return courses;
}
