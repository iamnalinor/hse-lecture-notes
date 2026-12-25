import { expect, test } from "bun:test";

import { COURSES, showCourses } from "../../src/grades/courses";
import { LAYOUTS } from "../../src/grades/layouts";

const stored = (id: string, marks: object) =>
  new Map([[id, { marks: { ...marks }, updatedAt: 1 }]]);
const mark = (value: number) => ({ high: value, low: value });

test("every element read from the sheets has a rule", () => {
  for (const { course, elements } of Object.values(LAYOUTS)) {
    const names = COURSES.find(({ id }) => id === course)?.elements.map(({ name }) => name);
    expect(elements.filter(({ element }) => names?.includes(element) !== true)).toEqual([]);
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

test("a guess is never added up, and of a range the calculator takes the lower bound", () => {
  const homework = { high: 3, low: 2.5, open: true };
  const [course] = showCourses(stored("aiya", { ДЗ: homework }));
  expect(course).toMatchObject({ calculator: { marks: { ДЗ: 2.5 } }, hasTotal: false });
  expect(course?.note).toContain("предположение");
  expect(showCourses(stored("unknown", {}))).toEqual([]);
});
