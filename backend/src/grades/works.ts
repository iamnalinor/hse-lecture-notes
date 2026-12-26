import type { ElementMark, StudentMarks } from "./marks";
import type { StoredPart } from "./work-parts";

import {
  readSeminars,
  readSubmissions,
  type Submissions,
  weighAlgebraHomework,
} from "./algebra-homework";
import { readDiscreteHomework, weighDiscreteHomework } from "./discrete-homework";
import { type Entry, readEntries, readHead, SheetLayoutError } from "./sheet";
import { shortName } from "./student";

/** Sheets with the works inside one element of the sheet of totals. */
type WorkSheet = { readonly course: string; readonly element: string } & (
  | { readonly homework: string }
  | { readonly seminars: number }
  | { readonly submissions: Submissions }
);

const discreteHomework = (homework: string) =>
  ({ course: "discrete", element: "ДЗ", homework }) as const;
const algebraSeminars = (seminars: number) =>
  ({ course: "algebra", element: "Семинары", seminars }) as const;
const algebraHomework = (number: number, due?: string) =>
  ({
    course: "algebra",
    element: "Семинары",
    submissions: { module: 2, name: `ДЗ-${number}`, ...(due !== undefined && { due }) },
  }) as const;

export const WORK_SHEETS = {
  algebra_homework_11: algebraHomework(11, "2026-11-25T03:00:00+03:00"),
  algebra_homework_12: algebraHomework(12, "2026-12-02T03:00:00+03:00"),
  algebra_homework_13: algebraHomework(13, "2026-12-09T03:00:00+03:00"),
  algebra_homework_14: algebraHomework(14, "2026-12-16T03:00:00+03:00"),
  algebra_homework_15: algebraHomework(15),
  algebra_seminars_1: algebraSeminars(1),
  algebra_seminars_2: algebraSeminars(2),
  discrete_homework_1a: discreteHomework("ДЗ-1А"),
  discrete_homework_1b: discreteHomework("ДЗ-1Б"),
  discrete_homework_1c: discreteHomework("ДЗ-1В"),
  discrete_homework_2a: discreteHomework("ДЗ-2А"),
  discrete_homework_2b: discreteHomework("ДЗ-2Б"),
  discrete_homework_2c: discreteHomework("ДЗ-2В"),
} as const satisfies Record<string, WorkSheet>;

export type WorkKind = keyof typeof WORK_SHEETS;

export function isWorkKind(value: string): value is WorkKind {
  return Object.hasOwn(WORK_SHEETS, value);
}

/** Forms ask for the surname and the given name only. */
export const SHORT_NAME_KINDS: readonly WorkKind[] = Object.keys(WORK_SHEETS).filter(
  (kind): kind is WorkKind => isWorkKind(kind) && "submissions" in WORK_SHEETS[kind],
);

/** Has the homework of those who did not send it: its weight is the same for the whole group. */
export const NOBODY = "";

/** The works of every student of a sheet, as marks that have nothing but parts. */
export function readWorks(
  cells: readonly (readonly string[])[],
  kind: WorkKind,
  sheetGroup: null | string,
): StudentMarks[] {
  const sheet: WorkSheet = WORK_SHEETS[kind];
  const head = readHead(cells);
  const listed = readEntries(head, sheetGroup);
  if (listed.length === 0) {
    throw new SheetLayoutError("no students");
  }
  const store = (entries: readonly Entry[], read: (entry: Entry) => readonly StoredPart[]) =>
    entries.map((entry) => ({
      group: entry.group,
      marks: { [sheet.element]: { parts: read(entry) } },
      name: entry.name,
    }));
  if ("homework" in sheet) {
    return store(listed, readDiscreteHomework(head, sheet.homework));
  }
  if ("seminars" in sheet) {
    return store(listed, readSeminars(head, listed, sheet.seminars));
  }
  // One student may have several answers.
  const entries = listed.map((entry) => ({ ...entry, name: shortName(entry.name) }));
  const students = new Map(entries.map((entry) => [entry.name, entry])).values().toArray();
  const nobody = { group: sheetGroup, name: NOBODY, row: [] };
  return store([nobody, ...students], readSubmissions(head, entries, sheet.submissions));
}

const DISCRETE_WORKS = Object.values(WORK_SHEETS).filter(({ course }) => course === "discrete");
const NAMES = new Intl.Collator("ru", { numeric: true });

/** The mark of the totals with the works the other sheets have for it. */
export function withWorks(
  course: string,
  mark: ElementMark | undefined,
  works: readonly StoredPart[],
): ElementMark | undefined {
  const sorted = works.toSorted((a, b) => NAMES.compare(a.name, b.name));
  if (course === "algebra") {
    return weighAlgebraHomework(mark, sorted);
  }
  // With a sheet not read yet the weights of the others would be wrong.
  return sorted.length === DISCRETE_WORKS.length
    ? { ...mark, parts: weighDiscreteHomework(sorted) }
    : mark;
}
