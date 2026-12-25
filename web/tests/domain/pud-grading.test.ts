import { describe, expect, it } from "vitest";

import {
  courseGrade,
  currentStage,
  formatWeight,
  formulaText,
  gradeFormula,
  gradeRows,
  roundingLabel,
  thresholdText,
  whenLabel,
} from "#web/domain/pud-grading.ts";
import { PudPageSchema } from "#web/domain/pud.ts";

const parse = (...grading: readonly object[]) =>
  PudPageSchema.parse({
    card: "https://www.hse.ru/ba/se/courses/1.html",
    credits: 8,
    final: "last",
    grading,
    id: "algebra",
    modules: [1, 4],
    status: "обязательный",
    teachers: [],
    title: "Алгебра",
  });

const stageOf = (stage: object) => {
  const [parsed] = parse({ modules: [1, 2], wrap: false, ...stage }).grading;
  if (parsed === undefined) {
    throw new Error("No stage");
  }
  return parsed;
};

const when = { modules: [1, 2] };
const WORKS = [
  { name: "КР-1", weight: 0.35, when },
  { name: "КР-2", weight: 0.35, when },
  { name: "ДЗ", weight: 0.3, when },
];
const optional = (exam: object) =>
  stageOf({
    elements: WORKS,
    optional_exam: { skip_from: 4, weight: 0.7, when: { session: 2 }, ...exam },
  });
const textOf = (stage: ReturnType<typeof stageOf>, isExamTaken: boolean) =>
  formulaText(gradeFormula(stage, isExamTaken));
const weights = (stage: ReturnType<typeof stageOf>, isExamTaken: boolean) =>
  gradeRows(stage, isExamTaken).map((row) => `${row.name} ${formatWeight(row.weight)}`);

const label = (value: Parameters<typeof whenLabel>[0]) =>
  whenLabel(value).replaceAll("\u{A0}", " ");

describe("grading of a syllabus", () => {
  it("writes weights as percents with a decimal comma", () => {
    expect(formatWeight(0.27)).toBe("27\u{A0}%");
    expect(formatWeight(0.105)).toBe("10,5\u{A0}%");
    expect(formatWeight(1 / 3)).toBe("33,3\u{A0}%");
  });

  it("writes announced dates and names the module of the rest", () => {
    expect(label({ modules: [1, 2] })).toBe("в течение семестра");
    expect(label({ modules: [3, 3] })).toBe("модуль 3");
    expect(label({ modules: [1, 3] })).toBe("модули 1–3");
    expect(label({ session: 2 })).toBe("сессия модуля 2");
    expect(label({ end_of: 3 })).toBe("конец модуля 3");
    expect(label({ date: "2026-12-25", time: "10:00" })).toBe("25 декабря, 10:00");
    expect(label({ dates: ["2026-10-22", "2026-10-23"] })).toBe("22–23 октября");
    expect(label({ deadline: "2026-11-07" })).toBe("до 7 ноября");
  });

  it("wraps the works where the syllabus says so, but not a lone exam", () => {
    expect(gradeFormula({ ...optional({}), wrap: true }, true).isWrapped).toBe(true);
    expect(gradeFormula({ ...optional({ weight: 1 }), wrap: true }, true).isWrapped).toBe(false);
  });

  it("puts the works before an optional exam in brackets with their share", () => {
    const stage = optional({ skip_rounded: true });
    const works = "(0,35 · КР-1 + 0,35 · КР-2 + 0,3 · ДЗ)";
    expect(textOf(stage, false)).toBe(`1 · ${works}`);
    expect(textOf(stage, true)).toBe(`0,3 · ${works} + 0,7 · Экзамен`);
    expect(weights(stage, false)).toEqual(["КР-1 35\u{A0}%", "КР-2 35\u{A0}%", "ДЗ 30\u{A0}%"]);
    expect(weights(stage, true)).toEqual([
      "КР-1 10,5\u{A0}%",
      "КР-2 10,5\u{A0}%",
      "ДЗ 9\u{A0}%",
      "Экзамен 70\u{A0}%",
    ]);
  });

  it("writes the weight of an exam that replaces everything before it", () => {
    const stage = optional({ weight: 1 });
    expect(textOf(stage, false)).toBe("0,35 · КР-1 + 0,35 · КР-2 + 0,3 · ДЗ");
    expect(textOf(stage, true)).toBe("1 · Экзамен");
    expect(weights(stage, true)).toEqual(["Экзамен 100\u{A0}%"]);
  });

  it("writes the fixed grade of those who skip the exam with its condition", () => {
    const stage = optional({ skip_from: 7.5, skip_grade: 8, weight: 0.6 });
    expect(textOf(stage, false)).toBe("8, если 0,35 · КР-1 + 0,35 · КР-2 + 0,3 · ДЗ ≥ 7,5");
    expect(textOf(stage, true)).toContain("0,4 · (");
  });

  it("lists averaged works under their sum, each with its date and share", () => {
    const stage = stageOf({
      elements: [
        {
          name: "ИДЗ",
          parts: [
            { name: "ИДЗ-1", when: { deadline: "2026-11-07" } },
            { name: "ИДЗ-2", when: { deadline: "2026-12-25" } },
          ],
          weight: 0.4,
          when,
        },
        { name: "КР", parts: [{ name: "КР-1" }, { name: "КР-2" }], weight: 0.2, when },
        { blocking: true, name: "Экзамен", threshold: 0.3, weight: 0.4, when: { session: 2 } },
      ],
    });
    const [homework, tests, exam] = gradeRows(stage, false);
    expect(homework).toMatchObject({
      parts: [
        { name: "ИДЗ-1", weight: 0.2, when: "до 7\u{A0}ноября" },
        { name: "ИДЗ-2", weight: 0.2, when: "до 25\u{A0}декабря" },
      ],
      when: "",
    });
    expect(tests).toMatchObject({
      parts: [{ when: "" }, { when: "" }],
      when: "в течение семестра",
    });
    expect(exam).toMatchObject({ isExam: true, threshold: 3 });
    expect(thresholdText(3)).toBe("3,0");
  });

  it("opens the semester under way", () => {
    const { grading } = parse(
      { elements: WORKS, modules: [1, 2], wrap: false },
      { elements: WORKS, modules: [3, 4], wrap: false },
    );
    expect(currentStage(grading, 2)).toBe(0);
    expect(currentStage(grading, 3)).toBe(1);
    expect(currentStage(grading.slice(1), 1)).toBe(0);
    expect(currentStage(grading, undefined)).toBe(0);
  });

  it("names the rounding and the course grade", () => {
    expect(roundingLabel(stageOf({ elements: WORKS }))).toBe("Арифметическое");
    expect(roundingLabel(stageOf({ elements: WORKS, rounding: "floor" }))).toContain("Вниз");
    const page = parse(
      { elements: WORKS, modules: [1, 2], wrap: false },
      { elements: WORKS, modules: [3, 4], wrap: false },
    );
    expect(courseGrade(page)).toBe("Оценка за 2 семестр");
    expect(courseGrade({ ...page, final: "mean_up" })).toContain("в пользу студента");
    expect(courseGrade({ ...page, final: undefined })).toBeUndefined();
  });
});
