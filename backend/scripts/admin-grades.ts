import { isSheetKind, type SheetKind } from "../src/grades/layouts";
import { normalizeGroup } from "../src/grades/student";
import { HOMEWORK_KIND } from "../src/grades/sync";
import { isWorkKind, SHORT_NAME_KINDS, type WorkKind } from "../src/grades/works";

/** The homework source, made by the migration. */
const HOMEWORK_SOURCE_ID = "aiya-homework";

export type GradeSource = {
  readonly id: string;
  readonly kind: SheetKind | WorkKind;
  readonly spreadsheetId: string;
  readonly gid: number;
  /** The group of a sheet with one group; absent when the sheet names groups itself. */
  readonly group?: string;
};

const isMatch = (value: unknown, pattern: RegExp): boolean =>
  typeof value === "string" && pattern.test(value);

const isGroup = (value: unknown): boolean =>
  typeof value === "string" && normalizeGroup(value) === value;

const isReadKind = (value: unknown): boolean =>
  typeof value === "string" && (isSheetKind(value) || isWorkKind(value));

/** A form does not name the group, and those who sent nothing are known only by it. */
const requiresGroup = (kind: unknown): boolean => SHORT_NAME_KINDS.some((form) => form === kind);

function isGradeSource(value: unknown): value is GradeSource {
  const source = (value ?? {}) as Partial<Record<keyof GradeSource, unknown>>;
  return (
    isMatch(source.id, /^[a-z\d-]+$/u) &&
    source.id !== HOMEWORK_SOURCE_ID &&
    isReadKind(source.kind) &&
    isMatch(source.spreadsheetId, /^[\w-]{20,}$/u) &&
    Number.isSafeInteger(source.gid) &&
    Number(source.gid) >= 0 &&
    (source.group === undefined ? !requiresGroup(source.kind) : isGroup(source.group))
  );
}

export function parseGradeSources(content: string): GradeSource[] {
  const sources: unknown = JSON.parse(content);
  if (!Array.isArray(sources)) {
    throw new TypeError("Expected a JSON array of grade sources");
  }
  const checked = sources.map((source: unknown, index) => {
    if (!isGradeSource(source)) {
      throw new Error(`Invalid grade source #${index + 1}`);
    }
    return source;
  });
  if (new Set(checked.map(({ id }) => id)).size !== checked.length) {
    throw new Error("Grade source ids repeat");
  }
  return checked;
}

/**
Marks of a removed or changed source go with it: they may be of another course. It is read at the next tick.
An unchanged source keeps its state, so its hourly checks go on as before.
*/
export function gradeSourcesSql(sources: readonly GradeSource[]): string {
  if (sources.length === 0) {
    return `DELETE FROM grade_sources WHERE kind <> '${HOMEWORK_KIND}';`;
  }
  // Every field passed `isGradeSource`, so no value holds a quote.
  const rows = sources.map(({ gid, group, id, kind, spreadsheetId }) => {
    const groupValue = group === undefined ? "NULL" : `'${group}'`;
    return `('${id}','${kind}','${spreadsheetId}',${gid},${groupValue})`;
  });
  return `DELETE FROM grade_sources WHERE kind <> '${HOMEWORK_KIND}'
  AND (id, kind, spreadsheet_id, gid, coalesce(student_group, '')) NOT IN (
    SELECT column1, column2, column3, column4, coalesce(column5, '') FROM (VALUES ${rows.join(",")}));
INSERT INTO grade_sources (id, kind, spreadsheet_id, gid, student_group) VALUES ${rows.join(",")}
ON CONFLICT(id) DO NOTHING;`;
}
