import { z } from "zod";

import type { Curriculum } from "./curriculum.ts";

/** Course syllabi (ПУД): `content/pud/<id>.yaml` → `pud/index.json` and `pud/<id>.json` (`pipeline/notes_build/pud.py`). */

export const PUD_TITLE = "Планы учебных дисциплин";
export const PUD_SCOPE = "programs";
export const PUD_DESCRIPTION =
  "Планы учебных дисциплин 1 курса ПИ ФКН: как считается оценка, элементы контроля и их веса, содержание курсов.";

const ModulesSchema = z.tuple([z.number(), z.number()]);
export type ModuleSpan = z.infer<typeof ModulesSchema>;

const PudIndexEntrySchema = z.object({
  credits: z.number(),
  group: z.literal("nis").optional(),
  hasGrading: z.boolean(),
  id: z.string(),
  modules: ModulesSchema,
  hours: z.number().optional(),
  status: z.string(),
  summary: z.string().optional(),
  title: z.string(),
});
export type PudIndexEntry = z.infer<typeof PudIndexEntrySchema>;
export const PudIndexSchema = z.array(PudIndexEntrySchema);

const ItemFields = {
  blocking: z.boolean().default(false),
  date: z.string().optional(),
  threshold: z.number().optional(),
  name: z.string(),
  weight: z.number(),
  when: z.string().optional(),
};
const PartSchema = z.object(ItemFields);
const ElementSchema = z.object({ ...ItemFields, parts: z.array(PartSchema).default([]) });
export type PudElement = z.infer<typeof ElementSchema>;

const FormulaSchema = z.object({ label: z.string(), tex: z.string(), when: z.string().optional() });
export type PudFormula = z.infer<typeof FormulaSchema>;

const StageSchema = z.object({
  elements: z.array(ElementSchema),
  formulas: z.array(FormulaSchema).default([]),
  modules: ModulesSchema,
  notes: z.array(z.string()).default([]),
});
export type PudStage = z.infer<typeof StageSchema>;

const RuleSchema = z.object({ items: z.array(z.string()), title: z.string() });
const SectionSchema = z.object({ title: z.string(), topics: z.string().optional() });
const TeacherSchema = z.object({ name: z.string(), url: z.string().optional() });

export const PudPageSchema = z.object({
  card: z.string(),
  credits: z.number(),
  final: z.string().optional(),
  format: z.string().optional(),
  grading: z.array(StageSchema).default([]),
  group: z.literal("nis").optional(),
  id: z.string(),
  language: z.string().optional(),
  modules: ModulesSchema,
  rules: z.array(RuleSchema).default([]),
  sections: z.array(SectionSchema).default([]),
  status: z.string(),
  summary: z.string().optional(),
  teachers: z.array(TeacherSchema),
  title: z.string(),
  volume: z.string().optional(),
});
export type PudPage = z.infer<typeof PudPageSchema>;

/** `0.105` → `10,5 %`: one decimal at most, a non-breaking space before the sign. */
export const formatWeight = (weight: number): string =>
  `${(Math.round(weight * 1000) / 10).toLocaleString("ru-RU")}\u{A0}%`;

export const modulesLabel = ([first, last]: ModuleSpan): string =>
  first === last ? `Модуль ${String(first)}` : `Модули ${String(first)}–${String(last)}`;

/** A block of the syllabi list: a category of the study plan, with the research seminars as one choice. */
export type PudBlock = {
  readonly courses: readonly PudIndexEntry[];
  readonly id: string;
  readonly seminars: readonly PudIndexEntry[];
  readonly title: string;
};

const NIS_ID = "nis";
const OTHER = "other";

/**
The list of syllabi in the blocks of the study plan on the home page (math, programming, the rest): a syllabus
goes where its discipline is, a research seminar where the seminar is, anything off the plan with the rest.
Inside a block the index order holds (by the module a course starts in), courses without credits last.
*/
export const pudBlocks = (
  index: readonly PudIndexEntry[],
  curriculum: Curriculum,
): readonly PudBlock[] => {
  const known = new Set(curriculum.categories.map((category) => category.id));
  const categoryOf = (entry: PudIndexEntry): string => {
    const id = entry.group === "nis" ? NIS_ID : entry.id;
    const category = curriculum.disciplines.find((row) => row.id === id)?.category ?? OTHER;
    return known.has(category) ? category : OTHER;
  };
  return curriculum.categories
    .map((category) => {
      const entries = index.filter((entry) => categoryOf(entry) === category.id);
      const courses = entries.filter((entry) => entry.group !== "nis");
      return {
        courses: [
          ...courses.filter((entry) => entry.credits > 0),
          ...courses.filter((entry) => entry.credits === 0),
        ],
        id: category.id,
        seminars: entries.filter((entry) => entry.group === "nis"),
        title: category.name,
      };
    })
    .filter((block) => block.courses.length + block.seminars.length > 0);
};

/** `0.105` → `0{,}105`: decimal commas in TeX without the space TeX puts after a comma. */
const texDecimals = (tex: string): string => tex.replaceAll(/(\d)\.(\d)/gu, "$1{,}$2");

/** The formulas of a stage: the written ones, or the weighted sum of its elements. */
export const stageFormulas = (stage: PudStage): readonly PudFormula[] => {
  const formulas =
    stage.formulas.length > 0
      ? stage.formulas
      : [
          {
            label: "Итог",
            tex: stage.elements
              .map((element) => String.raw`${String(element.weight)}\,\text{${element.name}}`)
              .join(" + "),
          },
        ];
  return formulas.map((formula) => ({ ...formula, tex: texDecimals(formula.tex) }));
};

/** Modules an element or part falls in, read from its `when` («сессия модуля 2», «модули 1–3»); the stage otherwise. */
export const whenSpan = (when: string | undefined, fallback: ModuleSpan): ModuleSpan => {
  const digits = [...(when ?? "").matchAll(/[1-4]/gu)].map((match) => Number(match[0]));
  const first = digits[0];
  const last = digits.at(-1);
  return first === undefined || last === undefined ? fallback : [first, last];
};

/** Whether an element is written in the session after its modules, not during them. */
export const isSession = (when: string | undefined): boolean => when?.includes("сесси") === true;

/** The module a day of the academic year falls in, by month: September–October is the first. */
export const moduleOfDay = (iso: string): number => {
  const month = Number(iso.slice(5, 7));
  if (month >= 9 && month <= 10) {
    return 1;
  }
  if (month >= 11) {
    return 2;
  }
  return month <= 3 ? 3 : 4;
};

/** The stage of grading that runs on that day; after the last one ends, the last one. */
export const currentStage = (stages: readonly PudStage[], iso: string): number => {
  const module = moduleOfDay(iso);
  const at = stages.findIndex((stage) => module <= stage.modules[1]);
  return at === -1 ? Math.max(stages.length - 1, 0) : at;
};

export const stageKey = ({ modules }: PudStage): string =>
  `${String(modules[0])}-${String(modules[1])}`;
