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

/** When a work takes place, in words of the build: a date only when it is announced. */
const WhenSchema = z.string();

const PartSchema = z.object({ name: z.string(), when: WhenSchema.optional() });
const ElementSchema = z.object({
  blocking: z.boolean().default(false),
  /** Under the threshold the grade is the mark of this work. */
  fail_is_grade: z.boolean().default(false),
  name: z.string(),
  note: z.string().optional(),
  parts: z.array(PartSchema).default([]),
  threshold: z.number().optional(),
  weight: z.number(),
  when: WhenSchema.optional(),
});
export type PudElement = z.infer<typeof ElementSchema>;

const OptionalExamSchema = z.object({
  skip_from: z.number(),
  skip_grade: z.number().optional(),
  /** Those who missed a work cannot skip the exam. */
  skip_needs_all: z.boolean().default(false),
  /** The accumulated grade is rounded before it is compared with `skip_from`. */
  skip_rounded: z.boolean().default(false),
  weight: z.number(),
  when: WhenSchema,
});

const StageSchema = z.object({
  elements: z.array(ElementSchema),
  /** The works are marked in points of the grade: the formula shows the weights in percent. */
  in_points: z.boolean().default(false),
  modules: ModulesSchema,
  optional_exam: OptionalExamSchema.optional(),
  rounding: z.string(),
  rounding_mode: z.enum(["arithmetic", "floor", "floor_below_4"]).default("arithmetic"),
  /** The syllabus is silent, the general rule of HSE works. */
  rounding_by_default: z.boolean(),
});
export type PudStage = z.infer<typeof StageSchema>;

const RuleSchema = z.object({ items: z.array(z.string()), title: z.string() });
const SectionSchema = z.object({ title: z.string(), topics: z.string().optional() });
const TeacherSchema = z.object({
  lecturer: z.boolean().default(false),
  name: z.string(),
  photo: z.string().optional(),
  url: z.string().optional(),
});
export type PudTeacher = z.infer<typeof TeacherSchema>;

export const PudPageSchema = z.object({
  card: z.string(),
  credits: z.number(),
  /** How the course grade follows from several stages. */
  final: z.string().optional(),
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
