import { z } from "zod";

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

const StageSchema = z.object({
  elements: z.array(ElementSchema),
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

export type PudRow =
  | { readonly entries: readonly PudIndexEntry[]; readonly kind: "nis" }
  | { readonly entry: PudIndexEntry; readonly kind: "course" };

export type PudGroup = { readonly rows: readonly PudRow[]; readonly title: string };

/**
The list in the documents section: by the module a course starts in (the index is already sorted), the
research seminars folded into one row where the first of them stands, courses without credits last.
*/
const NO_CREDITS = "Без кредитов";

const groupTitle = (entry: PudIndexEntry): string =>
  entry.credits === 0 ? NO_CREDITS : `Модуль ${String(entry.modules[0])}`;

export const groupPudIndex = (index: readonly PudIndexEntry[]): readonly PudGroup[] => {
  const seminars = index.filter((entry) => entry.group === "nis");
  const rows = index.flatMap((entry): { row: PudRow; title: string }[] => {
    if (entry.group !== "nis") {
      return [{ row: { entry, kind: "course" }, title: groupTitle(entry) }];
    }
    return entry === seminars[0]
      ? [{ row: { entries: seminars, kind: "nis" }, title: groupTitle(entry) }]
      : [];
  });
  const titles = [...new Set(rows.map(({ title }) => title))];
  const ordered = [
    ...titles.filter((title) => title !== NO_CREDITS),
    ...titles.filter((title) => title === NO_CREDITS),
  ];
  return ordered.map((title) => ({
    rows: rows.filter((item) => item.title === title).map(({ row }) => row),
    title,
  }));
};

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
