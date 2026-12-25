import { describe, expect, it } from "vitest";

import {
  courseGrade,
  currentStage,
  extraWeight,
  formatWeight,
  formulaText,
  gradeFormulas,
  gradeRows,
  roundingLabel,
  skipCondition,
  whenLabel,
} from "#web/domain/pud-grading.ts";
import { PudPageSchema } from "#web/domain/pud.ts";

const SPANS = [
  { from: "2026-09-01", module: 1, study_to: "2026-10-25", to: "2026-10-31", weeks: 8 },
  { from: "2026-11-01", module: 2, study_to: "2026-12-20", to: "2026-12-30", weeks: 7 },
  { from: "2027-01-09", module: 3, study_to: "2027-03-24", to: "2027-03-31", weeks: 10 },
  { from: "2027-04-01", module: 4, study_to: "2027-06-20", to: "2027-06-30", weeks: 10 },
];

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
  const [parsed] = parse({ modules: [1, 2], ...stage }).grading;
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
const texts = (stage: ReturnType<typeof stageOf>, isExamTaken: boolean) =>
  gradeFormulas(stage, isExamTaken).map((formula) => formulaText(formula));
const weights = (stage: ReturnType<typeof stageOf>, isExamTaken: boolean) =>
  gradeRows(stage, isExamTaken, SPANS).map((row) => `${row.name} ${formatWeight(row.weight)}`);

const label = (value: Parameters<typeof whenLabel>[0]) =>
  whenLabel(value, SPANS).replaceAll("\u{A0}", " ");

describe("grading of a syllabus", () => {
  it("writes weights as percents with a decimal comma", () => {
    expect(formatWeight(0.27)).toBe("27\u{A0}%");
    expect(formatWeight(0.105)).toBe("10,5\u{A0}%");
    expect(formatWeight(1 / 3)).toBe("33,3\u{A0}%");
  });

  it("turns modules and sessions into dates of the study plan", () => {
    expect(label({ modules: [1, 2] })).toBe("1 сентября – 20 декабря");
    expect(label({ session: 2 })).toBe("21–30 декабря");
    expect(label({ before_session: 2 })).toBe("11–20 декабря");
    expect(label({ end_of: 3 })).toBe("конец модуля, до 24 марта");
    expect(label({ date: "2026-12-25", time: "10:00" })).toBe("25 декабря, 10:00");
    expect(label({ dates: ["2026-10-22", "2026-10-23"] })).toBe("22–23 октября");
    expect(label({ deadline: "2026-11-07" })).toBe("до 7 ноября");
  });

  it("keeps modules and sessions when the study plan has no dates", () => {
    expect(whenLabel({ modules: [1, 1] }, undefined)).toBe("модуль 1");
    expect(whenLabel({ session: 2 }, undefined)).toBe("сессия модуля 2");
    expect(whenLabel({ before_session: 2 }, [])).toContain("перед сессией модуля 2");
    expect(whenLabel({ end_of: 3 }, [])).toBe("конец модуля 3");
  });

  it("counts НК before the grade and opens it up in the table when the exam is taken", () => {
    const stage = optional({ skip_rounded: true });
    const accumulated = "НК = 0,35·КР-1 + 0,35·КР-2 + 0,3·ДЗ";
    expect(texts(stage, false)).toEqual([accumulated, "Оценка = НК"]);
    expect(texts(stage, true)).toEqual([accumulated, "Оценка = 0,3·НК + 0,7·Экзамен"]);
    expect(weights(stage, false)).toEqual(["КР-1 35\u{A0}%", "КР-2 35\u{A0}%", "ДЗ 30\u{A0}%"]);
    expect(weights(stage, true)).toEqual([
      "КР-1 10,5\u{A0}%",
      "КР-2 10,5\u{A0}%",
      "ДЗ 9\u{A0}%",
      "Экзамен 70\u{A0}%",
    ]);
    expect(skipCondition(stage)).toBe(
      "НК — накопленная оценка. Экзамен можно не сдавать, если НК после округления не ниже 4.",
    );
  });

  it("does without НК when the exam replaces everything before it", () => {
    const stage = optional({ weight: 1 });
    expect(texts(stage, false)).toEqual(["Оценка = 0,35·КР-1 + 0,35·КР-2 + 0,3·ДЗ"]);
    expect(texts(stage, true)).toEqual(["Оценка = Экзамен"]);
    expect(weights(stage, true)).toEqual(["Экзамен 100\u{A0}%"]);
    expect(skipCondition(stage)).toBe("Экзамен можно не сдавать, если оценка без него не ниже 4.");
  });

  it("writes the fixed grade of those who skip the exam", () => {
    const stage = optional({ skip_from: 7.5, skip_grade: 8, weight: 0.6 });
    expect(texts(stage, false)[1]).toBe("Оценка = 8");
    expect(texts(stage, true)[1]).toBe("Оценка = 0,4·НК + 0,6·Экзамен");
    expect(skipCondition(stage)).toContain("не ниже 7,5");
  });

  it("shows averaged works as one with the dates of its parts", () => {
    const stage = stageOf({
      elements: [
        {
          name: "ИДЗ",
          parts: [
            { name: "ИДЗ-1", when: { deadline: "2026-11-07" } },
            { name: "ИДЗ-2", when: { deadline: "2026-12-25" } },
          ],
          weight: 0.4,
        },
        { blocking: true, name: "Экзамен", threshold: 0.35, weight: 0.65, when: { session: 2 } },
      ],
    });
    const [works, exam] = gradeRows(stage, false, SPANS);
    expect(works).toMatchObject({
      note: "среднее двух работ",
      threshold: undefined,
      when: "до 7\u{A0}ноября, до 25\u{A0}декабря",
    });
    expect(exam?.threshold).toBe(3.5);
    expect(skipCondition(stage)).toBeUndefined();
    expect(extraWeight(stage)).toBeCloseTo(1.05);
    expect(extraWeight(optional({}))).toBeUndefined();
  });

  it("opens the semester under way", () => {
    const { grading } = parse(
      { elements: WORKS, modules: [1, 2] },
      { elements: WORKS, modules: [3, 4] },
    );
    expect(currentStage(grading, SPANS, "2026-12-30")).toBe(0);
    expect(currentStage(grading, SPANS, "2026-12-31")).toBe(1);
    expect(currentStage(grading, SPANS, "2027-08-01")).toBe(1);
    expect(currentStage(grading, undefined, "2027-08-01")).toBe(0);
  });

  it("names the rounding and the course grade", () => {
    expect(roundingLabel(stageOf({ elements: WORKS }))).toBe("Арифметическое");
    expect(roundingLabel(stageOf({ elements: WORKS, rounding: "floor" }))).toContain("Вниз");
    const page = parse({ elements: WORKS, modules: [1, 2] }, { elements: WORKS, modules: [3, 4] });
    expect(courseGrade(page)).toBe("Оценка за 2 семестр");
    expect(courseGrade({ ...page, final: "mean_up" })).toContain("в пользу студента");
    expect(courseGrade({ ...page, final: undefined })).toBeUndefined();
  });
});
