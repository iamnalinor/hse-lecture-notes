import type { TrackedD1 } from "../db";
import type { FetchLike } from "../types";

import { readSnapshot } from "../aiya/store";
import { sha256Hex } from "../crypto";
import { logEvent } from "../logger";
import { CsvError, parseCsv } from "./csv";
import { fetchSheet, SourceError } from "./google-sheet";
import { readHomework, type SolvedEvent } from "./homework";
import { isSheetKind, LAYOUTS } from "./layouts";
import { mergeNamesakes, type StudentMarks } from "./marks";
import { readSheet, SheetLayoutError } from "./sheet";
import { isWorkKind, readWorks } from "./works";

/** Raise it when the way sheets are read changes: every source is then read again at its next check. */
const READER_VERSION = 16;
/** An hour between checks of a source, less the jitter of the five-minute cron. */
const INTERVAL_MS = 57 * 60_000;
/**
Sources per tick: 12 ticks an hour cover 48. An export costs two of the 50 external requests an invocation has on the
Free plan (Google redirects it), so a tick stays far below the limit.
*/
const SOURCES_PER_TICK = 4;

export const HOMEWORK_KIND = "aiya_homework";

type Source = {
  readonly id: string;
  readonly kind: string;
  readonly spreadsheet_id: null | string;
  readonly gid: null | number;
  readonly student_group: null | string;
  readonly version: null | string;
};

type Content = {
  readonly text: string;
  readonly read: () => StudentMarks[];
  /** By group, when the pages behind the marks were made; none for a sheet, which is read right now. */
  readonly pageTimes?: Readonly<Record<string, number>>;
};

// When a problem was solved for the first time. One already solved at its first event has no known moment, even when it
// was disqualified and accepted again later. `previous_at` is of the row with the least time, as SQLite promises for `min`.
const solvedSql = `SELECT group_id, contest_id, student_name, problem_id, min(retrieved_at) AS retrieved_at, previous_at
  FROM (SELECT *, first_value(old_status) OVER (
      PARTITION BY group_id, contest_id, student_name, problem_id ORDER BY retrieved_at, id
    ) AS initial_status FROM aiya_homework_status_events)
  WHERE new_status IN ('AC','OK','RJ') AND coalesce(initial_status, '') NOT IN ('AC','OK','RJ')
  GROUP BY group_id, contest_id, student_name, problem_id`;

async function homeworkContent(db: TrackedD1): Promise<Content> {
  const { groups } = await readSnapshot(db);
  const events = await db.all<SolvedEvent>(db.prepare(solvedSql));
  const students = readHomework(groups, events.results);
  const pageTimes = Object.fromEntries(
    Object.entries(groups).map(([group, page]) => [group, page.retrieved_at]),
  );
  return { pageTimes, read: () => students, text: JSON.stringify(students) };
}

async function sheetContent(fetcher: FetchLike, source: Source): Promise<Content> {
  const { gid, kind, spreadsheet_id: spreadsheetId, student_group: group } = source;
  if (spreadsheetId === null || gid === null || !(isSheetKind(kind) || isWorkKind(kind))) {
    throw new SourceError("misconfigured");
  }
  const text = await fetchSheet(fetcher, { gid, spreadsheetId });
  const read = (): StudentMarks[] => {
    const cells = parseCsv(text);
    return isWorkKind(kind)
      ? readWorks(cells, kind, group)
      : readSheet(cells, LAYOUTS[kind], group);
  };
  return { read: () => mergeNamesakes(read()), text };
}

/**
The source as it was when its check began. The admin may replace it while the sheet is loading: what was read is then
of another sheet, and nothing of it is written.
*/
const currentSql = `SELECT id FROM grade_sources
  WHERE id = ?1 AND json_array(kind, spreadsheet_id, gid, student_group) = ?2`;

const configOf = ({ gid, kind, spreadsheet_id: sheet, student_group: group }: Source): string =>
  JSON.stringify([kind, sheet, gid, group]);

// `marks_json` is the JSON `null` for a name several people share.
const rowsSql = `SELECT value->>'name' AS name, coalesce(value->>'group', '') AS student_group,
  value->'marks' AS marks_json FROM json_each(?3)`;

/** One transaction: rows of students who left the sheet go, the others are written only when they changed. */
function saveStatements(
  db: TrackedD1,
  source: Source,
  students: readonly StudentMarks[],
): D1PreparedStatement[] {
  const json = JSON.stringify(students);
  return [
    db
      .prepare(
        `DELETE FROM grade_marks WHERE source_id IN (${currentSql})
          AND (name, student_group) NOT IN (SELECT name, student_group FROM (${rowsSql}))`,
      )
      .bind(source.id, configOf(source), json),
    db
      .prepare(
        `INSERT INTO grade_marks (name, source_id, student_group, marks_json)
          SELECT name, ?1, student_group, marks_json FROM (${rowsSql}) WHERE EXISTS (${currentSql})
          ON CONFLICT DO UPDATE SET marks_json = excluded.marks_json
          WHERE marks_json <> excluded.marks_json`,
      )
      .bind(source.id, configOf(source), json),
  ];
}

function failureReason(error: unknown): string {
  return error instanceof SourceError ||
    error instanceof SheetLayoutError ||
    error instanceof CsvError
    ? error.message
    : "internal";
}

async function syncSource(
  db: TrackedD1,
  source: Source,
  { fetcher, now }: GradesSyncContext,
): Promise<null | string> {
  try {
    const content = await (source.kind === HOMEWORK_KIND
      ? homeworkContent(db)
      : sheetContent(fetcher, source));
    const version = `${READER_VERSION}:${await sha256Hex(content.text)}`;
    const save = version === source.version ? [] : saveStatements(db, source, content.read());
    await db.batch([
      ...save,
      db
        .prepare(
          `UPDATE grade_sources SET version = ?3, checked_at = ?4, succeeded_at = ?4, page_times = ?5, error = NULL WHERE id IN (${currentSql})`,
        )
        .bind(
          source.id,
          configOf(source),
          version,
          now,
          content.pageTimes === undefined ? null : JSON.stringify(content.pageTimes),
        ),
    ]);
    return null;
  } catch (error) {
    const reason = failureReason(error);
    await db.run(
      db
        .prepare(`UPDATE grade_sources SET checked_at = ?3, error = ?4 WHERE id IN (${currentSql})`)
        .bind(source.id, configOf(source), now, reason),
    );
    return reason;
  }
}

export type GradesSyncContext = { readonly fetcher: FetchLike; readonly now: number };

/** Checks the sources whose hour has come, the longest waiting first. A failing one keeps its last good marks. */
export async function syncGrades(db: TrackedD1, context: GradesSyncContext): Promise<void> {
  const due = await db.all<Source>(
    db
      .prepare(
        `SELECT id, kind, spreadsheet_id, gid, student_group, version FROM grade_sources
          WHERE checked_at <= ? ORDER BY checked_at, id LIMIT ?`,
      )
      .bind(context.now - INTERVAL_MS, SOURCES_PER_TICK),
  );
  const failed: { reason: string; source: string }[] = [];
  // One by one: each sheet is up to 130 KB of text, and nobody waits for the result.
  for (const source of due.results) {
    const reason = await syncSource(db, source, context);
    if (reason !== null) {
      failed.push({ reason, source: source.id });
    }
  }
  if (due.results.length > 0) {
    logEvent(failed.length === 0 ? "info" : "warn", "grades_sync", {
      checked: due.results.length,
      failed,
      ...db.telemetry.snapshot(),
    });
  }
}
