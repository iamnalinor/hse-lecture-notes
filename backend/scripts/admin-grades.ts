import { isSheetKind, type SheetKind } from "../src/grades/layouts";
import { normalizeGroup } from "../src/grades/student";
import { HOMEWORK_KIND } from "../src/grades/sync";

export type GradeSource = {
  readonly id: string;
  readonly kind: SheetKind;
  readonly spreadsheetId: string;
  readonly gid: number;
  /** The group of a sheet with one group; absent when the sheet names groups itself. */
  readonly group?: string;
};

const isMatch = (value: unknown, pattern: RegExp): boolean =>
  typeof value === "string" && pattern.test(value);

const isGroup = (value: unknown): boolean =>
  typeof value === "string" && normalizeGroup(value) === value;

function isGradeSource(value: unknown): value is GradeSource {
  const source = (value ?? {}) as Partial<Record<keyof GradeSource, unknown>>;
  return (
    isMatch(source.id, /^[a-z\d-]+$/u) &&
    typeof source.kind === "string" &&
    isSheetKind(source.kind) &&
    isMatch(source.spreadsheetId, /^[\w-]{20,}$/u) &&
    Number.isSafeInteger(source.gid) &&
    (source.group === undefined || isGroup(source.group))
  );
}

export function parseGradeSources(content: string): GradeSource[] {
  const sources: unknown = JSON.parse(content);
  if (!Array.isArray(sources) || sources.length === 0) {
    throw new Error("Expected a non-empty JSON array of grade sources");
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

/** Marks of a removed source go with it; a changed one is read again at the next tick. */
export function gradeSourcesSql(sources: readonly GradeSource[]): string {
  // Every field passed `isGradeSource`, so no value holds a quote.
  const rows = sources.map(({ gid, group, id, kind, spreadsheetId }) => {
    const groupValue = group === undefined ? "NULL" : `'${group}'`;
    return `('${id}','${kind}','${spreadsheetId}',${gid},${groupValue})`;
  });
  const ids = sources.map(({ id }) => `'${id}'`).join(",");
  return `DELETE FROM grade_sources WHERE kind <> '${HOMEWORK_KIND}' AND id NOT IN (${ids});
INSERT INTO grade_sources (id, kind, spreadsheet_id, gid, student_group) VALUES ${rows.join(",")}
ON CONFLICT(id) DO UPDATE SET kind = excluded.kind, spreadsheet_id = excluded.spreadsheet_id,
  gid = excluded.gid, student_group = excluded.student_group, version = NULL, checked_at = 0;`;
}
