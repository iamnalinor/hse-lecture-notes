import type { ElementLayout, Layout } from "./layouts";

import { type CourseMarks, type ElementMark, exact, type StudentMarks } from "./marks";
import { isFullName, nameKey, normalizeGroup } from "./student";

const NAME_HEADING = /^(?:ФИО|Студент|Фамилия, имя)$/iu;
const GROUP_HEADING = /^Группа$/iu;
/** Headings stand at the top, at most under a couple of service rows. */
const HEADING_ROWS = 5;

export class SheetLayoutError extends Error {}

type Column = { readonly at: number; readonly name: string };
type ElementColumns = {
  readonly element: string;
  readonly total: number | undefined;
  readonly taken: number | undefined;
  readonly parts: readonly Column[];
};
export type Head = {
  readonly nameAt: number;
  readonly groupAt: number;
  readonly headings: readonly string[];
  readonly rows: readonly (readonly string[])[];
};

/** «7,5» → 7.5. Words («Н/Я»), errors of formulas («#N/A») and empty cells are not marks. */
export function readNumber(cell: string | undefined): null | number {
  const value = cell === undefined || cell === "" ? NaN : Number(cell.replace(",", "."));
  return Number.isFinite(value) ? value : null;
}

export function readHead(rows: readonly (readonly string[])[]): Head {
  const top = rows
    .slice(0, HEADING_ROWS)
    .findIndex((row) => row.some((cell) => NAME_HEADING.test(cell)));
  const row = rows[top];
  if (row === undefined) {
    throw new SheetLayoutError("no column with names");
  }
  const nameAt = row.findIndex((cell) => NAME_HEADING.test(cell));
  const next = rows[top + 1] ?? [];
  // Merged headings take two rows: the lower one names the columns and has nothing under «ФИО».
  const isDouble = (next[nameAt] ?? "") === "" && next.some((cell) => /\p{L}/u.test(cell));
  return {
    groupAt: row.findIndex((cell) => GROUP_HEADING.test(cell)),
    headings: (isDouble ? next : row).map((cell) => cell.replaceAll(/\s+/gu, " ")),
    nameAt,
    rows: rows.slice(top + (isDouble ? 2 : 1)),
  };
}

/** Marks are out of 10: «75» is a slip of the pen for «7,5», not a mark. */
function readMark(cell: string | undefined): null | number {
  const mark = readNumber(cell);
  return mark !== null && mark >= 0 && mark <= 10 ? mark : null;
}

/** A heading may repeat further right, among absences and retakes: here and below the first one is the mark. */
function findParts(headings: readonly string[], parts: ElementLayout["parts"]): Column[] {
  const found = new Map<string, Column>();
  for (const [at, heading] of headings.entries()) {
    const number = parts?.heading.exec(heading)?.[1];
    if (parts !== undefined && number !== undefined && !found.has(number)) {
      found.set(number, { at, name: `${parts.prefix}${number}` });
    }
  }
  return found.values().toArray();
}

function findColumns(headings: readonly string[], layout: ElementLayout): ElementColumns {
  const { element } = layout;
  // Without the column the element would silently count as a zero.
  const find = (heading: RegExp | undefined): number | undefined => {
    const at = heading === undefined ? undefined : headings.findIndex((text) => heading.test(text));
    if (at === -1) {
      throw new SheetLayoutError(`no column for ${element}`);
    }
    return at;
  };
  const total = find(layout.total);
  const parts = findParts(headings, layout.parts);
  if (total === undefined && parts.length === 0) {
    throw new SheetLayoutError(`no column for ${element}`);
  }
  return { element, parts, taken: find(layout.taken), total };
}

/** A column where nobody has anything but zeros is a formula or a blank for a work nobody has been marked for. */
function markedColumns(rows: readonly (readonly string[])[]): ReadonlySet<number> {
  const marked = new Set<number>();
  for (const row of rows) {
    for (const [at, cell] of row.entries()) {
      if ((readMark(cell) ?? 0) !== 0) {
        marked.add(at);
      }
    }
  }
  return marked;
}

function readElement(
  columns: ElementColumns,
  row: readonly string[],
  marked: ReadonlySet<number>,
): ElementMark | null {
  const { taken } = columns;
  const read = (at: number | undefined): null | number => {
    if (at === undefined) {
      return null;
    }
    const isMarked = taken === undefined ? marked.has(at) : readNumber(row[taken]) === 1;
    return isMarked ? readMark(row[at]) : null;
  };
  const total = read(columns.total);
  const parts = columns.parts.map(({ at, name }) => {
    const mark = read(at);
    return mark === null ? { name } : { name, max: 10, ...exact(mark) };
  });
  return total === null && parts.every((part) => !("low" in part))
    ? null
    : { ...(total !== null && exact(total)), ...(parts.length > 0 && { parts }) };
}

export type Entry = {
  readonly group: null | string;
  readonly name: string;
  readonly row: readonly string[];
};

/**
Rows with a student. The group stands only in the first row of its students. A sheet that has lost all its groups is
an error: its layout changed, and the marks read before are kept.
*/
export function readEntries({ groupAt, nameAt, rows }: Head, sheetGroup: null | string): Entry[] {
  if (groupAt === -1 && sheetGroup === null) {
    throw new SheetLayoutError("no column with groups");
  }
  const entries: Entry[] = [];
  let group = sheetGroup;
  for (const row of rows) {
    const heading = row[groupAt] ?? "";
    // A heading may be none of our groups («Прочие»): its students have no group then.
    group = heading === "" ? group : normalizeGroup(heading);
    const name = nameKey(row[nameAt] ?? "");
    if (isFullName(name)) {
      entries.push({ group, name, row });
    }
  }
  checkGroups(entries, sheetGroup);
  return entries;
}

function checkGroups(entries: Entry[], sheetGroup: null | string): void {
  if (entries.length === 0) {
    throw new SheetLayoutError("no students");
  }
  if (sheetGroup !== null && entries.some((entry) => entry.group !== sheetGroup)) {
    throw new SheetLayoutError(`unexpected group in sheet for ${sheetGroup}`);
  }
  if (sheetGroup === null && entries.every((entry) => entry.group === null)) {
    throw new SheetLayoutError("no recognized groups");
  }
}

function readMarks(
  columns: readonly ElementColumns[],
  row: readonly string[],
  marked: ReadonlySet<number>,
): CourseMarks {
  const marks: CourseMarks = {};
  for (const column of columns) {
    const mark = readElement(column, row, marked);
    if (mark !== null) {
      marks[column.element] = mark;
    }
  }
  return marks;
}

/** Marks of every student of a sheet. Throws when a column the layout needs is gone, so the last good copy stays. */
export function readSheet(
  cells: readonly (readonly string[])[],
  layout: Layout,
  sheetGroup: null | string,
): StudentMarks[] {
  const head = readHead(cells);
  const columns = layout.elements.map((element) => findColumns(head.headings, element));
  const entries = readEntries(head, sheetGroup);
  const marked = markedColumns(entries.map(({ row }) => row));
  return entries.map(({ group, name, row }) => ({
    group,
    marks: readMarks(columns, row, marked),
    name,
  }));
}
