import { z } from "zod";

import { type Curriculum, groupByCategory } from "./curriculum.ts";
import { paths } from "./paths.ts";

/** Course syllabi (ПУД): `content/pud/<id>.yaml` → `pud/index.json` and `pud/<id>.json` (`pipeline/notes_build/pud.py`). */

export const PUD_TITLE = "Программы учебных дисциплин";
/** The section in the header, where the full title does not fit. */
export const PUD_SHORT = "ПУДы";
export const PUD_SCOPE = "programs";
export const PUD_DESCRIPTION =
  "Программы учебных дисциплин 1 курса ПИ ФКН: как считается оценка, элементы контроля и их веса, содержание курсов.";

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
const InputMaxSchema = z.number().positive().max(10).optional();
const ElementSchema = z.object({
  blocking: z.boolean().default(false),
  /** Under the threshold the grade is the mark of this work. */
  fail_is_grade: z.boolean().default(false),
  input_max: InputMaxSchema,
  name: z.string(),
  note: z.string().optional(),
  parts: z.array(PartSchema).default([]),
  /** The mark, or the mark of each part, is rounded to a whole number before it is weighed. */
  rounded: z.boolean().default(false),
  threshold: z.number().optional(),
  weight: z.number(),
  when: WhenSchema.optional(),
});
export type PudElement = z.infer<typeof ElementSchema>;

const OptionalExamSchema = z.object({
  input_max: InputMaxSchema,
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
  calculator_note: z.string().optional(),
  elements: z.array(ElementSchema),
  /** The works are marked in points of the grade: the formula shows the weights in percent. */
  in_points: z.boolean().default(false),
  modules: ModulesSchema,
  optional_exam: OptionalExamSchema.optional(),
  rounding: z.string(),
  rounding_mode: z.enum(["arithmetic", "floor", "floor_below_4"]).default("arithmetic"),
  /** The syllabus is silent, the general rule of HSE works. */
  rounding_by_default: z.boolean(),
  /** The teacher's sheet rounds the sum up to hundredths before the grade is rounded. */
  sum_rounded_up: z.boolean().default(false),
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

/** A block of the list of syllabi: a category of the study plan or the research seminars. */
export type PudBlock = {
  readonly entries: readonly PudIndexEntry[];
  readonly id: string;
  readonly title: string;
};

/** The block of the research seminars; the study plan names them by the same id. */
export const NIS_ID = "nis";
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
discipline is, anything off the plan at the end of the rest. The research seminars, a long list to choose one
from, come after everything else. Without the plan the courses are one block without a title.
*/
export const pudBlocks = (
  index: readonly PudIndexEntry[],
  curriculum: Curriculum | undefined,
): readonly PudBlock[] => {
  const courses = index.filter((entry) => entry.group !== "nis");
  const planned = new Set(curriculum?.disciplines.map((row) => row.id));
  const offPlan = courses.filter((entry) => !planned.has(entry.id));
  const blocks =
    curriculum === undefined
      ? [{ entries: courses, id: "all", title: "" }]
      : groupByCategory(curriculum).map(({ category, rows }) => ({
          entries: [
            ...rows.flatMap((row) => courses.filter((entry) => entry.id === row.id)),
            ...(category.id === OTHER ? offPlan : []),
          ],
          id: category.id,
          title: category.name,
        }));
  const seminars = {
    entries: index.filter((entry) => entry.group === "nis"),
    id: NIS_ID,
    title: "Научно-исследовательские семинары",
  };
  return [...blocks, seminars].filter((block) => block.entries.length > 0);
};
