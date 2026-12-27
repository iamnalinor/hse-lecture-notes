import type { CourseMarks, ElementMark } from "./marks";

import NAMES from "../../../content/program/course-names.json";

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
  /** The works of an element without marks: the others bring theirs with the marks. */
  readonly parts?: readonly string[];
  /** No source has these marks: the site says so instead of a dash, which means "not marked yet". */
  readonly unknown?: true;
};

type CourseRule = {
  /** Id of the syllabus. */
  readonly id: string;
  readonly title: string;
  /** The modules of the stage of the syllabus the marks belong to. */
  readonly modules: readonly [number, number];
  readonly elements: readonly ElementRule[];
  readonly note?: string;
};

const EXAM = "Экзамен";

export const COURSES: readonly CourseRule[] = [
  {
    elements: [
      { name: "КР-1" },
      { byParts: true, name: "ИДЗ" },
      {
        name: "Семинары",
        note: "Среднее за модули преподаватель округляет до целого, вклад работ показан до округления.",
      },
      { name: EXAM },
    ],
    id: "algebra",
    modules: [1, 2],
    title: NAMES.algebra.name,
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
    title: NAMES.calculus.name,
  },
  {
    elements: [{ name: "КР-1" }, { name: "КР-2" }, { name: "ДЗ" }, { name: EXAM, optional: true }],
    id: "discrete",
    modules: [1, 2],
    title: NAMES.discrete.name,
  },
  {
    elements: [{ name: "ДЗ-1" }, { name: "ДЗ-2" }, { name: EXAM }],
    id: "intro-se",
    modules: [1, 2],
    title: NAMES["intro-se"].short,
  },
  {
    elements: [
      { byParts: true, name: "КР", parts: ["КР-1", "КР-2", "КР-3"], unknown: true },
      { name: "ДЗ" },
      {
        name: "Защита ДЗ",
        note: "Это предположение: считаем задачи со статусом OK. Преподаватель может поставить меньше.",
      },
      { name: "Активность на семинарах", unknown: true },
      { name: EXAM, unknown: true },
    ],
    id: "aiya",
    modules: [2, 3],
    note: "ДЗ и защиты считаем сами по статусам задач в контестах, это не оценки преподавателя.",
    title: NAMES.aiya.short,
  },
];

export type StoredCourse = { readonly marks: CourseMarks; readonly updatedAt: number };

type ShownElement = ElementMark & {
  readonly name: string;
  readonly note?: string;
  readonly unknown?: true;
};

type ShownCourse = {
  readonly id: string;
  readonly title: string;
  readonly note?: string;
  readonly updatedAt: number;
  readonly elements: readonly ShownElement[];
  readonly calculator: {
    readonly modules: readonly [number, number];
    readonly isExamTaken: boolean;
    /** By element, or by `element/part`. Of a range the upper bound. */
    readonly marks: Readonly<Record<string, number>>;
  };
};

function showElement(
  { name, note, parts, unknown }: ElementRule,
  mark: ElementMark | undefined,
): ShownElement {
  return {
    ...(parts !== undefined && { parts: parts.map((part) => ({ name: part })) }),
    ...mark,
    name,
    ...(note !== undefined && { note }),
    ...(unknown && { unknown }),
  };
}

function calculatorMarks(
  rules: readonly ElementRule[],
  marks: CourseMarks,
): Readonly<Record<string, number>> {
  const fields = rules.flatMap(({ byParts, name }) => {
    const mark = marks[name];
    if (mark === undefined) {
      return [];
    }
    return byParts === true
      ? (mark.parts ?? []).map((part) => [`${name}/${part.name}`, part.high] as const)
      : [[name, mark.high] as const];
  });
  return Object.fromEntries(
    fields.filter((field): field is [string, number] => field[1] !== undefined),
  );
}

export function showCourses(stored: ReadonlyMap<string, StoredCourse>): ShownCourse[] {
  const courses: ShownCourse[] = [];
  for (const { elements, id, modules, note, title } of COURSES) {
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
      id,
      ...(note !== undefined && { note }),
      title,
      updatedAt,
    });
  }
  return courses;
}
