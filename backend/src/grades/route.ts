import type { TrackedD1 } from "../db";
import type { Env } from "../types";
import type { CourseMarks } from "./marks";

import { verifyCaptchaAllowance } from "../allowance/captcha";
import { clientIp } from "../http/ip-address";
import { RATE_LIMITED_MESSAGE } from "../http/public-error";
import { consumeRateLimit, rateLimitHeaders } from "../rate-limit/limiter";
import { networkKey } from "../rate-limit/network-key";
import { isSheetKind, LAYOUTS } from "./layouts";
import { isFullName, nameKey, normalizeGroup, withInitials } from "./student";
import { HOMEWORK_KIND } from "./sync";

export type GradesEnv = Pick<
  Env,
  "ALLOWANCE_JWT_SECRET" | "GRADES_RATE_LIMIT_PER_BROWSER" | "GRADES_RATE_LIMIT_PER_NETWORK"
>;

export type GradesCall = {
  readonly body: Record<string, unknown>;
  readonly db: TrackedD1;
  readonly env: GradesEnv;
  readonly request: Request;
};

type GradesResult = {
  readonly status: number;
  readonly body: Record<string, unknown>;
  readonly headers?: Headers;
};

type Row = {
  readonly name: string;
  readonly kind: string;
  readonly student_group: string;
  readonly marks_json: string;
  readonly succeeded_at: number;
};

const MAX_NAME_CHARS = 200;

const NOT_FOUND: GradesResult = {
  status: 404,
  body: {
    code: "student_not_found",
    message: "Не нашли такого студента в этой группе. Проверь ФИО и группу.",
  },
};

const text = (value: unknown): string => (typeof value === "string" ? value : "");

function courseOf(kind: string): null | string {
  if (kind === HOMEWORK_KIND) {
    return "aiya";
  }
  return isSheetKind(kind) ? LAYOUTS[kind].course : null;
}

async function readRows(db: TrackedD1, where: string, values: readonly string[]): Promise<Row[]> {
  const { results } = await db.all<Row>(
    db
      .prepare(
        `SELECT m.name, m.student_group, m.marks_json, s.kind, s.succeeded_at
          FROM grade_marks m JOIN grade_sources s ON s.id = m.source_id WHERE ${where}`,
      )
      .bind(...values),
  );
  return results;
}

/**
Homework of the student. Contests list some students under another group than the sheets do: such a row is taken only
when nobody else in the year has the same surname and initials.
*/
async function readHomeworkRows(db: TrackedD1, name: string, group: string): Promise<Row[]> {
  const key = withInitials(name);
  const rows = await readRows(db, "m.name = ?1 AND s.kind = ?2", [key, HOMEWORK_KIND]);
  const own = rows.filter((row) => row.student_group === group);
  if (own.length > 0 || rows.length !== 1) {
    return own;
  }
  const [surname = ""] = name.split(" ", 1);
  const relatives = await readRows(db, "m.name > ?1 AND m.name < ?2 AND s.kind <> ?3", [
    `${surname} `,
    `${surname}!`,
    HOMEWORK_KIND,
  ]);
  const names = new Set(
    relatives.map((row) => row.name).filter((other) => withInitials(other) === key),
  );
  return names.size === 1 && names.has(name) ? rows : [];
}

/** Rows of the student: found in the group by at least one sheet, whatever group the others put them in. */
async function readStudent(
  db: TrackedD1,
  key: string,
  group: string,
): Promise<"ambiguous" | Row[]> {
  // The patronymic may be left out: «примеров афанасий» finds every «примеров афанасий …».
  const rows = await readRows(db, "m.name = ?1 OR (m.name > ?2 AND m.name < ?3)", [
    key,
    `${key} `,
    `${key}!`,
  ]);
  const names = new Set(rows.filter((row) => row.student_group === group).map((row) => row.name));
  if (names.size > 1) {
    return "ambiguous";
  }
  const [name] = names;
  if (name === undefined) {
    // Only contests may know the student; then the group must be exactly theirs.
    const homework = await readHomeworkRows(db, key, group);
    return homework.filter((row) => row.student_group === group);
  }
  return [...rows.filter((row) => row.name === name), ...(await readHomeworkRows(db, name, group))];
}

function coursesOf(rows: readonly Row[], group: string): Record<string, unknown> {
  const courses: Record<string, { marks: CourseMarks; updatedAt: number }> = {};
  // The row of the asked group goes last and wins over a namesake from another one.
  const ordered = rows.toSorted(
    (a, b) => Number(a.student_group === group) - Number(b.student_group === group),
  );
  for (const row of ordered) {
    const course = courseOf(row.kind);
    if (course !== null) {
      courses[course] = {
        marks: JSON.parse(row.marks_json) as CourseMarks,
        updatedAt: row.succeeded_at,
      };
    }
  }
  return courses;
}

async function checkLimits(
  { env, request }: GradesCall,
  browserId: string,
): Promise<GradesResult | null> {
  for (const [binding, key] of [
    [env.GRADES_RATE_LIMIT_PER_BROWSER, browserId],
    [env.GRADES_RATE_LIMIT_PER_NETWORK, networkKey(clientIp(request))],
  ] as const) {
    const limit = await consumeRateLimit(binding, key);
    if (!limit.allowed) {
      return {
        status: 429,
        body: {
          code: "rate_limited",
          message: RATE_LIMITED_MESSAGE,
          retryAfterSec: limit.retryAfterSec,
        },
        headers: rateLimitHeaders(limit.retryAfterSec),
      };
    }
  }
  return null;
}

/**
POST /v1/grades: marks by full name and group. There is no password behind it, so a captcha and the limits only keep
the whole year from being read out by a script. Neither the name nor the answer is logged.
*/
export async function handleGrades(call: GradesCall): Promise<GradesResult> {
  const { body, db, env } = call;
  const allowance = await verifyCaptchaAllowance(env, text(body.allowance));
  if (allowance === null) {
    return {
      status: 401,
      body: {
        code: "allowance_expired",
        message: "Подтверди, что ты не робот, и попробуй еще раз.",
      },
    };
  }
  const key = nameKey(text(body.name).slice(0, MAX_NAME_CHARS));
  const group = normalizeGroup(text(body.group));
  if (group === null || !isFullName(key)) {
    return {
      status: 400,
      body: { code: "invalid_student", message: "Введи фамилию и имя полностью и выбери группу." },
    };
  }
  const refusal = await checkLimits(call, allowance.browserId);
  if (refusal !== null) {
    return refusal;
  }
  const rows = await readStudent(db, key, group);
  if (rows === "ambiguous") {
    return {
      status: 409,
      body: { code: "ambiguous_name", message: "В группе есть полный тезка. Добавь отчество." },
    };
  }
  return rows.length === 0
    ? NOT_FOUND
    : { status: 200, body: { courses: coursesOf(rows, group), group } };
}
