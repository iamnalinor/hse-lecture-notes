import type { TrackedD1 } from "../db";
import type { Env } from "../types";
import type { CourseMarks } from "./marks";

import { verifyCaptchaAllowance } from "../allowance/captcha";
import { clientIp } from "../http/ip-address";
import { RATE_LIMITED_MESSAGE } from "../http/public-error";
import { rateLimitHeaders } from "../rate-limit/limiter";
import { checkVisitorLimits } from "../rate-limit/visitor-limits";
import { showCourses, type StoredCourse } from "./courses";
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
          FROM grade_marks m JOIN grade_sources s ON s.id = m.source_id WHERE ${where}
          ORDER BY s.succeeded_at, s.id`,
      )
      .bind(...values),
  );
  return results;
}

/** The source lists several people under this name (`mergeNamesakes`). */
const isShared = (row: Row): boolean => row.marks_json === "null";

const inGroup = (rows: readonly Row[], group: string): Row[] =>
  rows.filter((row) => row.student_group === group);

/**
Homework of a student the sheets know by the full name. Contests write initials only, so the row is theirs when nobody
else fits it: in the group and among those without one, or in the whole year when contests list the student under
another group. There a full namesake is somebody else too.
*/
async function readHomeworkRows(db: TrackedD1, name: string, group: string): Promise<Row[]> {
  const key = withInitials(name);
  const [surname = ""] = name.split(" ", 1);
  const rows = await readRows(db, "m.name = ?1 AND s.kind = ?2", [key, HOMEWORK_KIND]);
  const own = rows.filter((row) => row.student_group === group);
  if (own.length === 0 && rows.length !== 1) {
    return [];
  }
  const relatives = await readRows(db, "m.name > ?1 AND m.name < ?2 AND s.kind <> ?3", [
    `${surname} `,
    `${surname}!`,
    HOMEWORK_KIND,
  ]);
  const candidates =
    own.length > 0
      ? relatives.filter((row) => row.student_group === group || row.student_group === "")
      : relatives;
  const isSomeoneElse = candidates.some(
    (row) =>
      withInitials(row.name) === key &&
      (row.name !== name ||
        isShared(row) ||
        (row.student_group !== "" && row.student_group !== group)),
  );
  if (isSomeoneElse) {
    return [];
  }
  return (own.length > 0 ? own : rows).filter((row) => !isShared(row));
}

/**
Rows of the student the sheets list in this group. A row of another group may be a namesake's and is never given; one
without a group is, when no other group has the name.
*/
async function readStudent(
  db: TrackedD1,
  key: string,
  group: string,
): Promise<"ambiguous" | Row[]> {
  // The patronymic may be left out: «примеров афанасий» finds every «примеров афанасий …».
  const found = await readRows(
    db,
    "s.kind <> ?1 AND (m.name = ?2 OR (m.name > ?3 AND m.name < ?4))",
    [HOMEWORK_KIND, key, `${key} `, `${key}!`],
  );
  const listed = inGroup(found, group);
  const names = new Set(listed.map((row) => row.name));
  if (names.size > 1 || listed.some((row) => isShared(row))) {
    return "ambiguous";
  }
  const [name] = names;
  if (name === undefined) {
    return [];
  }
  const rows = found.filter((row) => row.name === name);
  const hasNamesake = rows.some(
    (row) => isShared(row) || (row.student_group !== "" && row.student_group !== group),
  );
  return [
    // One list in the order of reading: `storedCourses` relies on it.
    ...rows.filter(
      (row) => row.student_group === group || (row.student_group === "" && !hasNamesake),
    ),
    ...(await readHomeworkRows(db, name, group)),
  ];
}

/** Two sheets may cover one course: the one read last wins. */
function storedCourses(rows: readonly Row[]): ReadonlyMap<string, StoredCourse> {
  const courses = new Map<string, StoredCourse>();
  for (const row of rows) {
    const course = courseOf(row.kind);
    if (course !== null) {
      courses.set(course, {
        marks: JSON.parse(row.marks_json) as CourseMarks,
        updatedAt: row.succeeded_at,
      });
    }
  }
  return courses;
}

async function checkLimits(
  { env, request }: GradesCall,
  browserId: string,
): Promise<GradesResult | null> {
  const limit = await checkVisitorLimits(
    {
      perBrowser: env.GRADES_RATE_LIMIT_PER_BROWSER,
      perNetwork: env.GRADES_RATE_LIMIT_PER_NETWORK,
    },
    { browserId, ip: clientIp(request) },
  );
  return limit.allowed
    ? null
    : {
        status: 429,
        body: {
          code: "rate_limited",
          message: RATE_LIMITED_MESSAGE,
          retryAfterSec: limit.retryAfterSec,
        },
        headers: rateLimitHeaders(limit.retryAfterSec),
      };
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
      body: {
        code: "invalid_student",
        message: "Введи фамилию и имя полностью и группу, например БПИ261.",
      },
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
      body: {
        code: "ambiguous_name",
        message: "В группе есть полный тезка. Попробуй добавить отчество.",
      },
    };
  }
  return rows.length === 0
    ? NOT_FOUND
    : { status: 200, body: { courses: showCourses(storedCourses(rows)), group: `БПИ${group}` } };
}
