import { z } from "zod";

import { type Curriculum, groupByCategory } from "./curriculum.ts";
import { paths } from "./paths.ts";

/** Course syllabi (ПУД): `content/pud/<id>.yaml` → `pud/index.json` and `pud/<id>.json` (`pipeline/notes_build/pud.py`). */

export const PUD_TITLE = "Планы учебных дисциплин";
/** The section in the header, where the full title does not fit. */
export const PUD_SHORT = "ПУДы";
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
const TeacherSchema = z.object({
  name: z.string(),
  photo: z.string().optional(),
  url: z.string().optional(),
});
export type PudTeacher = z.infer<typeof TeacherSchema>;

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

/** A row of the syllabi list: one syllabus, or the research seminars as one choice. */
export type PudRow =
  | { readonly entries: readonly PudIndexEntry[]; readonly kind: "seminars" }
  | { readonly entry: PudIndexEntry; readonly kind: "course" };

/** A block of the syllabi list: a category of the study plan. */
export type PudBlock = {
  readonly id: string;
  readonly rows: readonly PudRow[];
  readonly title: string;
};

const NIS_ID = "nis";
const OTHER = "other";

/** Where a row of the study plan leads: its syllabus, the seminars on the syllabi list; none without a syllabus. */
export const planLink = (index: readonly PudIndexEntry[], id: string): string | undefined => {
  if (id === NIS_ID) {
    return index.some((entry) => entry.group === "nis") ? paths.pudList(NIS_ID) : undefined;
  }
  return index.some((entry) => entry.id === id && entry.group !== "nis")
    ? paths.pud(id)
    : undefined;
};

/**
The list of syllabi in the blocks and the order of the study plan on the home page: a syllabus goes where its
discipline is, the research seminars as one row at the end of their block, anything off the plan at the end of the rest.
*/
export const pudBlocks = (
  index: readonly PudIndexEntry[],
  curriculum: Curriculum,
): readonly PudBlock[] => {
  const rowOf = (id: string): PudRow | undefined => {
    if (id === NIS_ID) {
      const entries = index.filter((entry) => entry.group === "nis");
      return entries.length > 0 ? { entries, kind: "seminars" } : undefined;
    }
    const entry = index.find((item) => item.id === id && item.group !== "nis");
    return entry === undefined ? undefined : { entry, kind: "course" };
  };
  const planned = new Set(curriculum.disciplines.map((row) => row.id));
  const offPlan: PudRow[] = index
    .filter((entry) => entry.group !== "nis" && !planned.has(entry.id))
    .map((entry) => ({ entry, kind: "course" }));
  return groupByCategory(curriculum)
    .map(({ category, rows }) => ({
      id: category.id,
      rows: [
        ...rows
          .map((row) => rowOf(row.id))
          .filter((row) => row !== undefined)
          .toSorted((a, b) => Number(a.kind === "seminars") - Number(b.kind === "seminars")),
        ...(category.id === OTHER ? offPlan : []),
      ],
      title: category.name,
    }))
    .filter((block) => block.rows.length > 0);
};

/** `0.105` → `0{,}105`: decimal commas in TeX without the space TeX puts after a comma. */
const texDecimals = (tex: string): string => tex.replaceAll(/(\d)\.(\d)/gu, "$1{,}$2");

/** The sum of the weights; it may exceed 1, extra credit is allowed. */
export const totalWeight = (stage: PudStage): number =>
  stage.elements.reduce((sum, element) => sum + element.weight, 0);

/** The category of the study plan a syllabus belongs to; the research seminars share one discipline. */
export const pudCategory = (page: PudPage, curriculum: Curriculum | undefined): string => {
  const id = page.group === "nis" ? NIS_ID : page.id;
  return curriculum?.disciplines.find((row) => row.id === id)?.category ?? OTHER;
};

const LONG_NAME = 24;

/** An element's name in TeX; a long one may break between its words, a line of a phone is shorter than it. */
const texName = (name: string): string => {
  const words = name.length > LONG_NAME ? name.split(" ") : [name];
  return words.map((word) => String.raw`\text{${word}}`).join(String.raw`\ \allowbreak`);
};

/** The formulas of a stage: the written ones, or the weighted sum of its elements. */
export const stageFormulas = (stage: PudStage): readonly PudFormula[] => {
  const formulas =
    stage.formulas.length > 0
      ? stage.formulas
      : [
          {
            label: "Итог",
            tex: stage.elements
              .map((element) => String.raw`${String(element.weight)}\,${texName(element.name)}`)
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
