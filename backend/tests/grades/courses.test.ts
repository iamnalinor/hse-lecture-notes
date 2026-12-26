import { expect, test } from "bun:test";

import { COURSES, showCourses } from "../../src/grades/courses";
import { type Layout, LAYOUTS } from "../../src/grades/layouts";

/** The semester of the syllabus the rule of the course is for. */
const syllabusStage = async (id: string, modules: readonly number[]) => {
  type Stage = {
    readonly modules: readonly number[];
    readonly elements: readonly {
      readonly name: string;
      readonly parts?: readonly { name: string }[];
    }[];
    readonly optional_exam?: object;
  };
  const file = Bun.file(new URL(`../../../content/pud/${id}.yaml`, import.meta.url));
  const { grading } = Bun.YAML.parse(await file.text()) as { readonly grading: readonly Stage[] };
  return grading.find((item) => Bun.deepEquals(item.modules, modules));
};

const stored = (id: string, marks: object) =>
  new Map([[id, { marks: { ...marks }, updatedAt: 1 }]]);
const mark = (value: number) => ({ high: value, low: value });

test("every element read from the sheets has a rule", () => {
  for (const { course, elements } of Object.values(LAYOUTS)) {
    const names = COURSES.find(({ id }) => id === course)?.elements.map(({ name }) => name);
    expect(elements.filter(({ element }) => names?.includes(element) !== true)).toEqual([]);
  }
});

test("every element has the name the syllabus gives it, or its mark would not count", async () => {
  for (const { elements, id, modules } of COURSES) {
    const stage = await syllabusStage(id, modules);
    const names = new Set(stage?.elements.map(({ name }) => name));
    for (const { byParts, name, optional } of elements) {
      const isKnown = optional === true ? stage?.optional_exam !== undefined : names.has(name);
      expect([id, name, isKnown]).toEqual([id, name, true]);
      const element = stage?.elements.find((item) => item.name === name);
      expect([id, name, element?.parts !== undefined]).toEqual([id, name, byParts === true]);
    }
  }
});

test("works the syllabus averages have the names the sheets give them", async () => {
  const layouts: readonly Layout[] = Object.values(LAYOUTS);
  const averaged = COURSES.flatMap(({ elements, id, modules }) =>
    elements.flatMap(({ byParts, name, unknown }) =>
      byParts === true && unknown !== true ? { id, modules, name } : [],
    ),
  );
  expect(averaged).not.toEqual([]);
  for (const { id, modules, name } of averaged) {
    const stage = await syllabusStage(id, modules);
    const works = stage?.elements.find((element) => element.name === name)?.parts ?? [];
    const layout = layouts.find(({ course }) => course === id);
    const prefix = layout?.elements.find(({ element }) => element === name)?.parts?.prefix;
    expect(works.map((work) => work.name)).toEqual(
      works.map((_, index) => `${prefix}${index + 1}`),
    );
  }
});

test("works the syllabus averages go to the calculator one by one", () => {
  const parts = [{ max: 10, name: "ИДЗ-1", ...mark(8) }, { name: "ИДЗ-2" }];
  const [course] = showCourses(stored("algebra", { ИДЗ: { parts }, "КР-1": mark(6.5) }));
  expect(course?.calculator.marks).toEqual({ "ИДЗ/ИДЗ-1": 8, "КР-1": 6.5 });
  expect(course?.elements.map(({ name }) => name)).toEqual(["КР-1", "ИДЗ", "Семинары", "Экзамен"]);
});

test("an exam one may skip is shown only with a mark", () => {
  const [without] = showCourses(stored("discrete", { ДЗ: mark(9) }));
  expect(without?.elements.map(({ name }) => name)).toEqual(["КР-1", "КР-2", "ДЗ"]);
  expect(without?.calculator.isExamTaken).toBe(false);
  const [taken] = showCourses(stored("discrete", { Экзамен: mark(7) }));
  expect(taken?.calculator).toMatchObject({ isExamTaken: true, marks: { Экзамен: 7 } });
});

test("the calculator takes a guess and the lower bound of a range, and works no source has are called unknown", () => {
  const homework = { high: 3, low: 2.5 };
  const guess = { ...mark(1), guessed: true };
  const [course] = showCourses(stored("aiya", { ДЗ: homework, "Защита ДЗ": guess }));
  expect(course?.calculator.marks).toEqual({ ДЗ: 2.5, "Защита ДЗ": 1 });
  expect(course?.elements.filter(({ unknown }) => unknown).map(({ name }) => name)).toEqual([
    "КР",
    "Активность на семинарах",
    "Экзамен",
  ]);
  expect(showCourses(stored("unknown", {}))).toEqual([]);
});
