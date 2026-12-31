import { expect, it } from "vitest";

import { accumulate, GradesSchema } from "#web/domain/grades.ts";
import { PudPageSchema } from "#web/domain/pud.ts";

/** What agents are told about the grades API: the examples must stay true to what the site computes. */
import guide from "../../../content/agents/grades.md?raw";

const stageOf = (elements: readonly object[]) => {
  const [stage] = PudPageSchema.parse({
    card: "https://www.hse.ru/ba/se/courses/1.html",
    credits: 8,
    grading: [{ modules: [1, 2], rounding: "arithmetic", rounding_by_default: false, elements }],
    id: "calculus",
    modules: [1, 4],
    status: "обязательный",
    teachers: [],
    title: "Курс",
  }).grading;
  if (stage === undefined) {
    throw new Error("No stage");
  }
  return stage;
};

it("shows a response the site itself accepts and can sum up", () => {
  const example = /```json\n(?<json>.*?)```/su.exec(guide)?.groups?.["json"] ?? "";
  const [course] = GradesSchema.parse(JSON.parse(example)).courses;
  if (course === undefined) {
    throw new Error("The example has no course");
  }
  const stage = stageOf([
    { name: "ДЗ", weight: 0.1 },
    { name: "КР-1", weight: 0.2 },
    { name: "КР-2", weight: 0.7 },
  ]);
  expect(accumulate(stage, course).sum).toEqual({ high: 1.95, low: 1.95 });
});

it("explains the rounding of a composite element as the site does it", () => {
  expect(guide).toContain("ИДЗ-1 = 7.4 и ИДЗ-2 = 7.5 дают 0.06 × 7 + 0.06 × 8 = 0.90");
  const stage = stageOf([
    { name: "ИДЗ", parts: [{ name: "ИДЗ-1" }, { name: "ИДЗ-2" }], rounded: true, weight: 0.12 },
    { name: "Экзамен", weight: 0.88 },
  ]);
  const calculator = {
    isExamTaken: false,
    marks: { "ИДЗ/ИДЗ-1": 7.4, "ИДЗ/ИДЗ-2": 7.5 },
    modules: [1, 2] as [number, number],
  };
  expect(accumulate(stage, { calculator, elements: [] }).sum).toEqual({ high: 0.9, low: 0.9 });
});
