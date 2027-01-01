import { expect, spyOn, test } from "bun:test";

import type { FetchLike } from "../../src/types";

import { gradeSourcesSql, parseGradeSources } from "../../scripts/admin-grades";
import { TrackedD1 } from "../../src/db";
import { alertStaleSources } from "../../src/grades/alert";
import { handleGrades } from "../../src/grades/route";
import { syncGrades } from "../../src/grades/sync";
import { answering } from "../support/async";
import { SqliteD1Shim } from "../support/d1";
import { makeTestEnv } from "../support/env";
import { FAKE_LIMITS } from "../support/rate-limit";

type Shown = { readonly id: string; readonly elements: readonly { readonly name: string }[] };
const coursesOf = ({ body }: { readonly body: Record<string, unknown> }): readonly Shown[] =>
  (body.courses ?? []) as readonly Shown[];
const idsOf = (answer: { readonly body: Record<string, unknown> }): string[] =>
  coursesOf(answer).map(({ id }) => id);
const HOUR = 3_600_000;
const start = Date.now();
const headings = "ФИО,ДЗ 1 (оценка),ДЗ 2 (оценка),Экзамен";
const csv = (rows: string) =>
  new Response(`${headings}\n${rows}`, { headers: { "Content-Type": "text/csv" } });
const isTotals = (url: string): boolean => new URL(url).searchParams.get("gid") === "0";
const sheet = (rows: readonly string[]) =>
  new Response(rows.join("\n"), { headers: { "Content-Type": "text/csv" } });
const spreadsheetId = "invented-spreadsheet-id";
const source = (group: string) => ({
  gid: Number(group),
  group,
  id: `intro-se-${group}`,
  kind: "intro_se_group",
  spreadsheetId,
});

const load = (shim: SqliteD1Shim, sources: readonly object[]): void => {
  const checked = parseGradeSources(JSON.stringify(sources));
  shim.sqlite.run(gradeSourcesSql(checked));
};

function fixture(groups: readonly string[]) {
  const shim = new SqliteD1Shim();
  const sources = parseGradeSources(JSON.stringify(groups.map((group) => source(group))));
  shim.sqlite.run(gradeSourcesSql(sources));
  const db = new TrackedD1(shim.asD1());
  const env = makeTestEnv(shim.asD1());
  const sync = async (hour: number, answer: (url: string) => Response) => {
    const fetcher: FetchLike = answering((input) => answer(input as string));
    await syncGrades(db, { fetcher, now: start + hour * HOUR });
  };
  const ask = async (name: string, group: string, ip = "203.0.113.7") =>
    await handleGrades({
      body: { group, name },
      db,
      env,
      request: new Request("https://worker.test/v1/grades", {
        headers: { "CF-Connecting-IP": ip },
      }),
    });
  return { ask, db, shim, sync };
}

test("a source is read hourly, written only when changed and kept through a failure", async () => {
  const warnings = spyOn(console, "warn").mockImplementation(() => undefined);
  const { ask, db, shim, sync } = fixture(["261"]);
  try {
    let requests = 0;
    const answer = (rows: string) => () => {
      requests += 1;
      return csv(rows);
    };
    const marks = async (name = "Примеров Афанасий") => coursesOf(await ask(name, "261"))[0];
    await sync(0, answer("Примеров Афанасий,9,,\nТестова Вера,8,,"));
    await sync(0.5, answer("Примеров Афанасий,1,,"));
    expect(requests).toBe(1);
    expect((await marks()) as unknown).toEqual({
      calculator: { isExamTaken: false, marks: { "ДЗ-1": 9 }, modules: [1, 2] },
      elements: [{ high: 9, low: 9, name: "ДЗ-1" }, { name: "ДЗ-2" }, { name: "Экзамен" }],
      id: "intro-se",
      title: "ВвПИ",
      updatedAt: start,
    });

    await sync(1, answer("Примеров Афанасий,9,7,\nТестова Вера,8,,"));
    const written = db.telemetry.rowsWritten;
    await sync(2, answer("Примеров Афанасий,9,7,\nТестова Вера,8,,"));
    // Two sources were checked, the sheet and the homework; no marks were touched.
    expect(db.telemetry.rowsWritten - written).toBe(2);

    await sync(3, () => new Response("<html>Sign in</html>"));
    await sync(
      4,
      () => new Response(`Фамилия\nПримеров`, { headers: { "Content-Type": "text/csv" } }),
    );
    expect((await marks()) as unknown).toMatchObject({
      calculator: { marks: { "ДЗ-1": 9, "ДЗ-2": 7 } },
      updatedAt: start + 2 * HOUR,
    });
    expect(
      shim.sqlite.query("SELECT error FROM grade_sources WHERE id='intro-se-261'").values(),
    ).toEqual([["no column with names"]]);

    await sync(5, answer('"Примеров Афанасий,9,7,\nТестова Вера,8,,'));
    await sync(6, answer('"Примеров" Афанасий,9,7,\nТестова Вера,8,,'));
    expect(await marks("Тестова Вера")).toMatchObject({ updatedAt: start + 2 * HOUR });

    // Cut off in the middle of a row, and a quote inside a cell.
    await sync(6.96, answer("Тестова Вера,8,,\nПримеров Афанасий,9"));
    await sync(7.92, answer('Примеров Афанасий,9",7,\nТестова Вера,8,,'));
    expect(await marks("Тестова Вера")).toMatchObject({ updatedAt: start + 2 * HOUR });
    expect(await marks()).toMatchObject({ updatedAt: start + 2 * HOUR });

    await sync(9, answer("Примеров Афанасий,9,7,"));
    expect(await marks("Тестова Вера")).toBeUndefined();
    expect(JSON.stringify(warnings.mock.calls)).not.toContain(spreadsheetId);
  } finally {
    warnings.mockRestore();
  }
});

test("a tick takes a few sources, the longest waiting first", async () => {
  const groups = Array.from({ length: 10 }, (_, index) => `26${index + 1}`);
  const { shim, sync } = fixture(groups);
  const perTick: number[] = [];
  for (const tick of [0, 1, 2, 3]) {
    let requests = 0;
    await sync(tick / 12, () => {
      requests += 1;
      return csv("Примеров Афанасий,9,,");
    });
    perTick.push(requests);
  }
  // The homework is a source too, but it makes no requests.
  expect(perTick).toEqual([3, 4, 3, 0]);
  expect(shim.sqlite.query("SELECT count(*) FROM grade_marks").values()).toEqual([[10]]);
});

test("lookups are limited by network", async () => {
  const { ask } = fixture(["261"]);
  for (let lookup = 0; lookup < FAKE_LIMITS.GRADES_RATE_LIMIT_PER_NETWORK; lookup++) {
    expect((await ask("Тестова Вера", "261")).status).toBe(404);
  }
  const refused = await ask("Тестова Вера", "261");
  expect(refused).toMatchObject({ body: { code: "rate_limited", retryAfterSec: 60 }, status: 429 });
  expect(refused.headers?.get("Retry-After")).toBe("60");
  expect((await ask("Тестова Вера", "261", "198.51.100.9")).status).toBe(404);
});

test("lookup needs the group and an unambiguous name", async () => {
  const { ask, shim, sync } = fixture(["261", "262"]);
  shim.sqlite.run(`UPDATE aiya_homework_snapshot SET revision = 1, groups_json = ?`, [
    JSON.stringify({
      261: {
        etag: null,
        retrieved_at: 1,
        contests: { 2403: { "примеров а. б.": { 1: "AC" }, "примеров а. в.": { 1: null } } },
        deadlines: { 2403: Date.parse("2027-01-16T10:00:00+03:00") },
      },
      263: {
        etag: null,
        retrieved_at: 1,
        contests: {
          2403: {
            "другой о.": { 1: "AC" },
            "другой о. о.": { 1: "AC" },
            "тестова а. и.": { 1: "AC" },
          },
        },
      },
    }),
  ]);
  await sync(0, (url) =>
    csv(
      url.endsWith("261")
        ? "Примеров Афанасий Борисович,9,,\nПримеров Афанасий Викторович,8,,\nТестова Алёна Игоревна,7,,"
        : "Другой Олег Олегович,5,,\nДругой Олег,5,,\nТестова Арина Ивановна,5,,",
    ),
  );
  const status = async (...args: Parameters<typeof ask>) => (await ask(...args)).status;
  expect(await status("Тестова", "261")).toBe(400);
  expect(await status("Тестова Алена", "260")).toBe(400);
  expect(await status("Тестова Алена", "262")).toBe(404);
  expect(await status("Тестова Ал", "261")).toBe(404);
  expect(await status("ТЕСТОВА  алена", "261")).toBe(200);
  expect(await status("Примеров Афанасий", "261")).toBe(409);
  const { body } = await ask("Примеров Афанасий Борисович", "261");
  expect(body).toMatchObject({
    courses: [
      { calculator: { marks: { "ДЗ-1": 9 } }, id: "intro-se" },
      {
        elements: [
          {
            name: "КР",
            parts: [{ name: "КР-1" }, { name: "КР-2" }, { name: "КР-3" }],
            unknown: true,
          },
          { high: 10 / 42, low: 10 / 42, name: "ДЗ" },
          { name: "Защита ДЗ" },
          { name: "Активность на семинарах", unknown: true },
          { name: "Экзамен", unknown: true },
        ],
        id: "aiya",
      },
    ],
    group: "БПИ261",
  });
  // Contests list them under another group: the first is the only one in the year, the second has a namesake.
  expect(idsOf(await ask("Другой Олег Олегович", "262"))).toContain("aiya");
  expect(idsOf(await ask("Тестова Алена", "261"))).not.toContain("aiya");
  for (let index = 0; index < 3; index += 1) {
    await ask("Тестова Алена", "261");
  }
  expect(await status("Тестова Алена", "261")).toBe(429);
});

test("homework of a student without a patronymic, dated by the first event of a problem", async () => {
  const { ask, shim, sync } = fixture(["261"]);
  const contests = { 2401: { "примеров а. -.": { 1: "AC", 2: "AC" } } };
  const deadlines = { 2401: Date.parse("2026-12-12T10:00:00+03:00") };
  shim.sqlite.run(`UPDATE aiya_homework_snapshot SET revision = 1, groups_json = ?`, [
    JSON.stringify({ 261: { contests, deadlines, etag: null, retrieved_at: 1 } }),
  ]);
  for (const [problem, before, after, day] of [
    [1, null, "AC", 22],
    // Solved before anything was seen: accepting it again does not tell when.
    [2, "AC", "DQ", 21],
    [2, "DQ", "AC", 23],
  ] as const) {
    shim.sqlite.run(
      `INSERT INTO aiya_homework_status_events
        (group_id, contest_id, student_name, problem_id, old_status, new_status, retrieved_at)
        VALUES (261, 2401, 'примеров а. -.', ?, ?, ?, ?)`,
      [problem, before, after, Date.parse(`2026-12-${String(day)}T12:00:00Z`)],
    );
  }
  await sync(0, () => csv("Примеров Афанасий -,9,,"));
  const { body } = await ask("Примеров Афанасий", "261");
  expect(body).toHaveProperty("courses.1.elements.1.parts.0", {
    cases: [
      { mark: 1.5, when: "Если сдал до дедлайна" },
      { mark: 1.25, when: "Если сдал со штрафом 0.75x" },
    ],
    deadline: "2026-12-12T10:00:00+03:00",
    high: 1.5,
    low: 1.25,
    max: 7,
    name: "ДЗ-1",
  });
});

test("homework is as fresh as the page it was read from", async () => {
  const { ask, shim, sync } = fixture(["261"]);
  const made = start - 5 * HOUR;
  const contests = { 2403: { "примеров а.": { 1: "AC" } } };
  const snapshot = (at: number) =>
    shim.sqlite.run(`UPDATE aiya_homework_snapshot SET revision = 1, groups_json = ?`, [
      JSON.stringify({ 261: { contests, etag: null, retrieved_at: at } }),
    ]);
  snapshot(made);
  await sync(0, () => csv("Примеров Афанасий,9,,"));
  const answer = async () => (await ask("Примеров Афанасий", "261")).body;
  expect(await answer()).toHaveProperty("courses.0.updatedAt", start);
  expect(await answer()).toHaveProperty("courses.1.updatedAt", made);
  // A newer page is not in the marks yet.
  snapshot(start + HOUR);
  expect(await answer()).toHaveProperty("courses.1.updatedAt", made);
  await sync(2, () => csv("Примеров Афанасий,9,,"));
  expect(await answer()).toHaveProperty("courses.1.updatedAt", start + HOUR);
});

test("marks of other people are never given", async () => {
  const { ask, shim, sync } = fixture(["261", "262"]);
  shim.sqlite.run(`UPDATE aiya_homework_snapshot SET revision = 1, groups_json = ?`, [
    JSON.stringify({
      261: {
        etag: null,
        retrieved_at: 1,
        contests: {
          2403: {
            "общая в.": { 1: "AC" },
            "примеров а. б.": { 1: "AC" },
            "тезкин а. б.": { 1: "AC" },
          },
        },
      },
    }),
  ]);
  await sync(0, (url) =>
    csv(
      url.endsWith("261")
        ? "Примеров Афанасий Борисович,9,,\nТезкин Антон Борисович,8,,\nТезкин Андрей Богданович,8,,\nОбщая Вера,7,,"
        : "Общая Вера,5,,\nДругой Олег,5,,",
    ),
  );
  // The surname and the initials fit, the name does not.
  expect((await ask("Примеров Антон Богданович", "261")).status).toBe(404);
  // Two people of the group share the initials the contests know.
  expect(idsOf(await ask("Тезкин Антон Борисович", "261"))).not.toContain("aiya");
  // Contests list one «Общая В.» in 261: she is not the one of 262.
  expect(idsOf(await ask("Общая Вера", "262"))).not.toContain("aiya");
  // A full namesake from another group with marks in a course the first one has none in.
  shim.sqlite.run("UPDATE grade_sources SET kind = 'calculus_group' WHERE id = 'intro-se-262'");
  const courses = async (group: string) => idsOf(await ask("Общая Вера", group));
  expect(await courses("261")).toEqual(["intro-se", "aiya"]);
  expect(await courses("262")).toEqual(["calculus"]);
});

test("marks of full namesakes are given to neither of them", async () => {
  const { ask, shim, sync } = fixture(["261", "262"]);
  const rows = ["Примеров Афанасий Борисович,9,,", "Примеров Афанасий Борисович,3,,"];
  const others = "Тестова Вера Ивановна,7,,\nОбщая Анна Ильинична,6,,\nОдин Лев .,5,,";
  const contests = {
    2403: {
      "общая а. и.": { 1: "AC" },
      "один л. -.": { 1: "AC" },
      "один л. .": { 1: null },
      "тестова в. и.": { 1: "AC" },
    },
  };
  shim.sqlite.run(`UPDATE aiya_homework_snapshot SET revision = 1, groups_json = ?`, [
    JSON.stringify({ 261: { contests, etag: null, retrieved_at: 1 } }),
  ]);
  for (const [hour, order] of [rows, rows.toReversed()].entries()) {
    await sync(hour, (url) =>
      csv(url.endsWith("261") ? `${order.join("\n")}\n${others}` : "Другой Олег,5,,"),
    );
    expect((await ask("Примеров Афанасий Борисович", "261")).status).toBe(409);
  }
  const courses = async (name: string) => idsOf(await ask(name, "261"));
  expect(await courses("Общая Анна")).toEqual(["intro-se", "aiya"]);
  // Two people of the contest have the same initials; a dot stands for a patronymic, as a dash does.
  expect(await courses("Один Лев")).toEqual(["intro-se"]);
  // The homework may belong to somebody a sheet lists without a group.
  shim.sqlite.run(`INSERT INTO grade_marks (name, source_id, student_group, marks_json)
    VALUES ('тестова валерия игоревна', 'intro-se-262', '', '{}')`);
  expect(await courses("Тестова Вера")).toEqual(["intro-se"]);
});

test("of two sheets of a course the one read last wins, with a group or without", async () => {
  const { ask, shim, sync } = fixture(["261", "262"]);
  await sync(0, (url) => csv(`Примеров Афанасий,${url.endsWith("261") ? "9" : "5"},,`));
  shim.sqlite.run("UPDATE grade_marks SET student_group = '' WHERE source_id = 'intro-se-262'");
  const readAt = async (grouped: number, ungrouped: number) => {
    const set = "UPDATE grade_sources SET succeeded_at = ? WHERE id = ?";
    shim.sqlite.run(set, [grouped, "intro-se-261"]);
    shim.sqlite.run(set, [ungrouped, "intro-se-262"]);
    return (await ask("Примеров Афанасий", "261")).body;
  };
  const grouped = await readAt(2, 1);
  expect(grouped).toHaveProperty("courses.0.updatedAt", 2);
  expect(grouped).toHaveProperty("courses.0.elements.0.high", 9);
  const ungrouped = await readAt(1, 2);
  expect(ungrouped).toHaveProperty("courses.0.updatedAt", 2);
  expect(ungrouped).toHaveProperty("courses.0.elements.0.high", 5);
});

const discreteSheets = (url: string) =>
  sheet(
    isTotals(url)
      ? [
          'Группа,Студент,КР1,КР2,ДЗ2,"Студент\nСДАЕТ экзамен",ИК2',
          "261,Примеров Афанасий,5,6,7,0,",
        ]
      : [
          "Группа,ФИО,Действительная группа,1а,2*,Защита: штраф,Балл,Балл*",
          "261,Примеров Афанасий,261,1,,,1,0",
        ],
  );

test("works from sheets of their own go under the mark of the sheet of totals", async () => {
  const { ask, shim, sync } = fixture([]);
  const works = ["1a", "1b", "1c", "2a", "2b", "2c"].map((id) => `discrete_homework_${id}`);
  const kinds = ["discrete_totals", ...works];
  const sources = kinds.map((kind, gid) => ({ gid, id: `s${gid}`, kind, spreadsheetId }));
  load(shim, sources);
  await sync(0, discreteSheets);
  await sync(1 / 12, discreteSheets);
  const [course] = coursesOf(await ask("Примеров Афанасий", "261"));
  expect(course?.elements.at(-1)).toMatchObject({ high: 7, low: 7, name: "ДЗ" });
  expect(course?.elements.at(-1)).toHaveProperty("parts.5.name", "ДЗ-2В");
});

test("homework of a form is found by the short name, unless two people of the group share it", async () => {
  const { ask, shim, sync } = fixture([]);
  const forms = [11, 12, 13, 14].map((number) => `algebra_homework_${number}`);
  const kinds = ["algebra_totals", ...forms, "algebra_seminars_1", "algebra_seminars_2"];
  const sources = kinds.map((kind, gid) => ({
    gid,
    group: "261",
    id: `s${gid}`,
    kind,
    spreadsheetId,
  }));
  load(shim, sources);
  const names = ["Примеров Афанасий Борисович", "Тестова Вера А", "Общая Анна А", "Общая Анна Б"];
  const totals = names.map((name) => `${name},8,,,,`);
  const sent = ["Примеров Афанасий", "Общая Анна"].map(
    (name) => `24.11.2026 10:00:00,${name},Решено`,
  );
  const answer = (url: string) => {
    if (isTotals(url)) {
      return sheet(["ФИО,Семинары итог,ИДЗ 1,ИДЗ 2,КР 1,Экзамен", ...totals]);
    }
    const isForm = Number(new URL(url).searchParams.get("gid")) <= forms.length;
    const marked = names.map((name) => `${name},1,,`);
    return sheet(
      isForm
        ? ['Отметка времени,"Фамилия, имя",№ 1', ...sent]
        : ["ФИО,,,", ",ДЗ-1,,", ",Число задач,Сдано позже,", ...marked],
    );
  };
  await sync(0, answer);
  const seminars = async (name: string) =>
    coursesOf(await ask(name, "261"))[0]?.elements.find((item) => item.name === "Семинары");
  // Some sheets are not read yet: only the mark of the teacher is known.
  expect(await seminars("Примеров Афанасий")).toMatchObject({ high: 8, low: 8 });
  expect(await seminars("Примеров Афанасий")).not.toHaveProperty("parts");
  await sync(1 / 12, answer);
  expect(await seminars("Примеров Афанасий Борисович")).toMatchObject({ high: 10, low: 6 });
  expect(await seminars("Примеров Афанасий")).toMatchObject({ high: 10, low: 6 });
  // The course is as fresh as the oldest sheet its marks come from.
  shim.sqlite.run("UPDATE grade_sources SET succeeded_at = ? WHERE id = 's0'", [start + HOUR]);
  shim.sqlite.run("UPDATE grade_sources SET succeeded_at = ? WHERE id = 's1'", [start - HOUR]);
  expect((await ask("Примеров Афанасий", "261")).body).toHaveProperty(
    "courses.0.updatedAt",
    start - HOUR,
  );
  expect(await seminars("Тестова Вера")).toMatchObject({ high: 6, low: 6 });
  // The answer may be of either of them, so nobody gets it.
  expect(await seminars("Общая Анна А")).toMatchObject({ high: 8, low: 8 });
  expect(await seminars("Общая Анна А")).not.toHaveProperty("parts");
  // The row for everybody who did not send it is nobody's marks.
  expect((await ask("", "261")).status).toBe(400);
});

test("a changed source loses its marks at once, an unchanged one keeps them", async () => {
  const { shim, sync } = fixture(["261", "262"]);
  await sync(0, () => csv("Примеров Афанасий,9,,"));
  const changed = [source("261"), { ...source("262"), kind: "calculus_group" }];
  const sources = parseGradeSources(JSON.stringify(changed));
  shim.sqlite.run(gradeSourcesSql(sources));
  const marked = () => shim.sqlite.query("SELECT source_id FROM grade_marks").values();
  expect(marked()).toEqual([["intro-se-261"]]);
  const checked = shim.sqlite.query("SELECT id, checked_at FROM grade_sources ORDER BY id");
  expect(checked.values()).toEqual([
    ["aiya-homework", start],
    ["intro-se-261", start],
    ["intro-se-262", 0],
  ]);
  shim.sqlite.run(gradeSourcesSql(parseGradeSources("[]")));
  expect(marked()).toEqual([]);
});

test("a sheet read for a source that was replaced meanwhile is thrown away", async () => {
  const { shim, sync } = fixture(["261"]);
  const replace = (patch: object) => {
    const sources = parseGradeSources(JSON.stringify([{ ...source("261"), ...patch }]));
    shim.sqlite.run(gradeSourcesSql(sources));
  };
  const state = () =>
    shim.sqlite
      .query("SELECT version, checked_at, error FROM grade_sources WHERE id = 'intro-se-261'")
      .values();
  await sync(0, () => {
    replace({ kind: "calculus_group" });
    return csv("Примеров Афанасий,9,,");
  });
  expect(shim.sqlite.query("SELECT count(*) FROM grade_marks").values()).toEqual([[0]]);
  expect(state()).toEqual([[null, 0, null]]);
  await sync(1, () => {
    replace({ gid: 5 });
    return new Response("<html>Sign in</html>");
  });
  expect(state()).toEqual([[null, 0, null]]);
});

const parse = (patch: object) => () =>
  parseGradeSources(JSON.stringify([{ ...source("261"), ...patch }]));

test("the owner hears of a source that keeps failing, not of a single failure", async () => {
  const { db, sync } = fixture(["261"]);
  const sent: string[] = [];
  const env = { OWNER_TELEGRAM_ID: "42", TELEGRAM_BOT_TOKEN: "test" };
  const check = async (hour: number) => {
    const fetcher: FetchLike = answering((_input, init) => {
      sent.push(init?.body as string);
      return Response.json({ ok: true });
    });
    await alertStaleSources(env, db, { fetcher, now: start + hour * HOUR });
  };
  await sync(0, () => csv("Примеров Афанасий,9,,"));
  await sync(1, () => new Response("<html>Sign in</html>"));
  await check(1);
  expect(sent).toEqual([]);
  await sync(3, () => new Response("<html>Sign in</html>"));
  await check(3);
  await check(4);
  expect(sent).toHaveLength(1);
  expect(sent[0]).toContain("intro-se-261");
  expect(sent[0]).not.toContain(spreadsheetId);
  await sync(5, () => csv("Примеров Афанасий,9,,"));
  await check(12);
  expect(sent).toHaveLength(1);
});

test("a letter that Russian does not have is part of a name", async () => {
  const { ask, sync } = fixture(["261"]);
  await sync(0, () => csv("Іваненко Їжак,9,,"));
  expect(idsOf(await ask("Іваненко Їжак", "261"))).toContain("intro-se");
});

test("the list of sources is checked before it becomes SQL", () => {
  expect(parse({})()).toHaveLength(1);
  expect(parse({ kind: "algebra_seminars_1" })()).toHaveLength(1);
  for (const patch of [
    { id: "a'b" },
    { id: "aiya-homework" },
    { kind: "other" },
    { gid: "0" },
    { gid: -1 },
    { group: "260" },
  ]) {
    expect(parse(patch)).toThrow("Invalid grade source #1");
  }
  // Those who sent nothing are known only by the group of the form.
  expect(parse({ group: undefined })()).toHaveLength(1);
  expect(parse({ group: undefined, kind: "algebra_homework_11" })).toThrow("#1");
  expect(() => parseGradeSources(JSON.stringify([source("261"), source("261")]))).toThrow("repeat");
});

test("a group column with no recognized group preserves the last good marks", async () => {
  const { ask, shim, sync } = fixture([]);
  load(shim, [{ gid: 0, id: "s0", kind: "discrete_totals", spreadsheetId }]);
  await sync(0, discreteSheets);
  const before = await ask("Примеров Афанасий", "261");
  expect(before.status).toBe(200);
  await sync(1, () =>
    sheet([
      'Группа,Студент,КР1,КР2,ДЗ2,"Студент\nСДАЕТ экзамен",ИК2',
      ",Примеров Афанасий,1,1,1,0,",
    ]),
  );
  expect((await ask("Примеров Афанасий", "261")).body).toEqual(before.body);
  expect(
    shim.sqlite.query("SELECT succeeded_at,error FROM grade_sources WHERE id='s0'").get(),
  ).toEqual({ succeeded_at: start, error: "no recognized groups" });
});

test.each(["2611", "262"])(
  "a pinned-group sheet rejects rows with another group (%s) and keeps the last good marks",
  async (wrongGroup) => {
    const { ask, shim, sync } = fixture(["261"]);
    await sync(0, () => sheet([`Группа,${headings}`, `261,Примеров Афанасий,9,,`]));
    const before = await ask("Примеров Афанасий", "261");
    expect(before.status).toBe(200);
    await sync(1, () => sheet([`Группа,${headings}`, `${wrongGroup},Примеров Афанасий,4,,`]));
    expect((await ask("Примеров Афанасий", "261")).body).toEqual(before.body);
    expect((await ask("Примеров Афанасий", "262")).status).toBe(404);
    expect(
      shim.sqlite
        .query("SELECT succeeded_at,error FROM grade_sources WHERE id='intro-se-261'")
        .get(),
    ).toEqual({ succeeded_at: start, error: "unexpected group in sheet for 261" });
  },
);
