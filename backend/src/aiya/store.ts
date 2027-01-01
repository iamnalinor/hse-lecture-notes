import type { TrackedD1 } from "../db";

import { logEvent } from "../logger";
import { type Group, GROUPS, isHomeworkId, safeEtag, type Status } from "./source";

type Groups = Record<string, Group>;
type Snapshot = { revision: number; groups: Groups; size?: number };
/** Group, contest, student, problem, the old status and the new one, the times of the page and of the one before it. */
type Change = [string, string, string, string, Status, Status, number, number];
/** There was no page before with this student: what they had solved by now was solved at an unknown moment. */
const NEVER_SEEN = 0;

function isRecord(value: unknown): value is Record<string, unknown> {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value) &&
    Object.keys(value).length > 0
  );
}

function isValidTasks(tasks: unknown): boolean {
  return (
    isRecord(tasks) &&
    Object.entries(tasks).every(
      ([problem, status]) =>
        isHomeworkId(problem) && [null, "AC", "OK", "RJ", "DQ"].includes(status as Status),
    )
  );
}

function isValidStudents(students: unknown): boolean {
  return (
    isRecord(students) &&
    Object.entries(students).every(
      ([name, tasks]) =>
        name.length > 0 &&
        !name.includes("�") &&
        name === name.trim().toLowerCase().replaceAll(/\s+/gu, " ") &&
        isValidTasks(tasks),
    )
  );
}

// The grades API emits a four-digit year in Moscow time.
const lastDeadline = Date.parse("9999-12-31T23:59:59.999+03:00");

function isValidDeadlines(deadlines: unknown): boolean {
  return (
    deadlines === undefined ||
    (typeof deadlines === "object" &&
      deadlines !== null &&
      !Array.isArray(deadlines) &&
      Object.entries(deadlines).every(
        ([id, at]) =>
          isHomeworkId(id) &&
          typeof at === "number" &&
          Number.isSafeInteger(at) &&
          at > 0 &&
          at <= lastDeadline,
      ))
  );
}

export function isValidGroup(g: unknown): boolean {
  return (
    isRecord(g) &&
    typeof g.retrieved_at === "number" &&
    Number.isSafeInteger(g.retrieved_at) &&
    g.retrieved_at > 0 &&
    g.retrieved_at <= 8_640_000_000_000_000 &&
    isValidDeadlines(g.deadlines) &&
    isRecord(g.contests) &&
    Object.entries(g.contests).every(
      ([id, students]) => isHomeworkId(id) && isValidStudents(students),
    )
  );
}

export async function readSnapshot(db: TrackedD1): Promise<Snapshot> {
  const result = await db.all<{ revision: number; groups_json: string }>(
    db.prepare("SELECT revision, groups_json FROM aiya_homework_snapshot WHERE id=1"),
  );
  const row = result.results[0];
  if (row === undefined) {
    throw new Error("Missing AIYA snapshot");
  }
  const groups = JSON.parse(row.groups_json) as Groups;
  if (
    (row.revision !== 0 && !isRecord(groups)) ||
    Object.entries(groups).some(([key, g]) => !(GROUPS.includes(key) && isValidGroup(g)))
  ) {
    throw new Error("Invalid AIYA snapshot");
  }
  for (const group of Object.values(groups)) {
    // A snapshot made before deadlines were read needs the whole page, not a 304.
    group.etag = group.deadlines === undefined ? null : safeEtag(group.etag);
  }
  return { revision: row.revision, groups, size: result.meta.size_after };
}

/** A status seen for the first time is an event too: the comment in migration 0005 predates this rule. */
function changes(group: string, old: Group, page: Group): Change[] {
  const events: Change[] = [];
  for (const [contest, students] of Object.entries(page.contests)) {
    for (const [student, tasks] of Object.entries(students)) {
      appendChanges([group, contest, student], old.contests[contest]?.[student], tasks);
    }
  }
  return events;
  function appendChanges(
    prefix: [string, string, string],
    previous: Record<string, Status> | undefined,
    tasks: Record<string, Status>,
  ) {
    for (const [problem, after] of Object.entries(tasks)) {
      const before = previous?.[problem];
      if ((before ?? null) === after) {
        continue;
      }
      const previousAt = before === undefined ? NEVER_SEEN : old.retrieved_at;
      events.push([...prefix, problem, before ?? null, after, page.retrieved_at, previousAt]);
    }
  }
}

function isNewer(key: string, old: Group | undefined, page: Group): boolean {
  if (old === undefined) {
    return true;
  }
  const delta = Math.floor(page.retrieved_at / 60_000) - Math.floor(old.retrieved_at / 60_000);
  if (delta === 0 && JSON.stringify(old.contests) !== JSON.stringify(page.contests)) {
    logEvent("warn", "aiya_time_conflict", { group: key });
    return false;
  }
  if (delta > 5) {
    logEvent("warn", "aiya_generation_gap", {
      group: key,
      from: old.retrieved_at,
      to: page.retrieved_at,
      minutes: delta,
    });
  }
  return (
    page.retrieved_at > old.retrieved_at ||
    (page.retrieved_at === old.retrieved_at &&
      (page.etag !== old.etag || (old.deadlines === undefined && page.deadlines !== undefined)))
  );
}

// A failed revision check must abort the whole batch. A conditional UPDATE
// affecting zero rows would still allow all the event inserts to commit.
const saveSql = `INSERT INTO aiya_homework_snapshot (id, revision, groups_json)
  VALUES (1, CASE WHEN (SELECT revision FROM aiya_homework_snapshot WHERE id=1) = ?
                 THEN ? + 1 ELSE -1 END, ?)
  ON CONFLICT(id) DO UPDATE SET revision=excluded.revision, groups_json=excluded.groups_json`;
const eventsSql = `INSERT INTO aiya_homework_status_events
  (group_id,contest_id,student_name,problem_id,old_status,new_status,retrieved_at,previous_at)
  SELECT value->>0,value->>1,value->>2,value->>3,value->>4,value->>5,value->>6,value->>7 FROM json_each(?)`;

function merge(snapshot: Snapshot, pages: Groups) {
  const groups = { ...snapshot.groups };
  const events: Change[] = [];
  let isDirty = false;
  for (const [key, page] of Object.entries(pages)) {
    const old = groups[key];
    if (!isNewer(key, old, page)) {
      continue;
    }
    if (old !== undefined) {
      events.push(...changes(key, old, page));
    }
    // A deadline that is gone from the page or cannot be read keeps its last known value.
    groups[key] = { ...page, deadlines: { ...old?.deadlines, ...page.deadlines } };
    isDirty = true;
  }
  return { groups, events, isDirty };
}

function checkTime(deadline: number) {
  if (Date.now() >= deadline) {
    throw new Error("AIYA sync deadline exceeded");
  }
}

async function save(
  db: TrackedD1,
  snapshot: Snapshot,
  { pages, deadline }: Update,
): Promise<number> {
  const { groups, events, isDirty } = merge(snapshot, pages);
  if (!isDirty) {
    return 0;
  }
  const json = JSON.stringify(groups);
  const bytes = new TextEncoder().encode(json).length;
  if (bytes >= 1_000_000) {
    logEvent("warn", "aiya_snapshot_size", { bytes });
  }
  const statements = [db.prepare(saveSql).bind(snapshot.revision, snapshot.revision, json)];
  for (let i = 0; i < events.length; i += 250) {
    const chunk = JSON.stringify(events.slice(i, i + 250));
    statements.push(db.prepare(eventsSql).bind(chunk));
  }
  checkTime(deadline);
  await db.batch(statements);
  return events.length;
}

type Update = { pages: Groups; deadline: number };
export async function persist(db: TrackedD1, snapshot: Snapshot, update: Update): Promise<number> {
  try {
    return await save(db, snapshot, update);
  } catch {
    // Includes a lost response after a successful commit. Never replay a stale batch.
    checkTime(update.deadline);
    return await save(db, await readSnapshot(db), update);
  }
}
