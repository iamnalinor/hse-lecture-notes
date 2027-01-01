import { expect, test } from "bun:test";

import type { Group, Status } from "../../src/aiya/source";

import { contestSolutions } from "../../src/aiya/contest-solutions/client";
import { parsePage } from "../../src/aiya/contest-solutions/page";
import { persist, readSnapshot } from "../../src/aiya/store";
import { synchronize } from "../../src/aiya/sync";
import { TrackedD1 } from "../../src/db";
import { answering } from "../support/async";
import { SqliteD1Shim } from "../support/d1";

const row = `<tr><td class="student">Примеров&nbsp;А.  Б.</td><td>1</td><td class="dot"></td>
<td>11</td><td class="dot"><abbr><img src="/img/ac_0.svg"></abbr></td></tr>`;
function html(group = "261", rows = row) {
  return `<html><head><title>Домашнее задание для группы ${group}</title></head><body>
 <div id="tablink_hw1"></div><div id="block_hw1"><a href="?contest_id=2401&amp;locale_id=1">ДЗ</a>
 <table>${rows}</table></div><footer>Обновлено 12 декабря 2026 в 02:20.</footer></body></html>`;
}
const generated = Date.parse("2026-12-11T23:20:18Z");
function parse(body: string, modified = "") {
  return parsePage("261", body, new Headers({ "Last-Modified": modified }));
}
test("source clock, numeric problem labels, canonical names and verdicts", () => {
  for (const icon of ["ac_0", "ok_2", "rj", "dq"]) {
    const page = parse(
      html().replace("ac_0", () => icon),
      new Date(generated).toUTCString(),
    );
    expect(page.retrieved_at).toBe(generated);
    expect(page.contests).toEqual({
      2401: { "примеров а. б.": { 1: null, 11: icon.slice(0, 2).toUpperCase() as Status } },
    });
  }
  expect(parse(html(), "0").retrieved_at).toBe(generated - 18_000);
  expect(
    parse(html().replace("Обновлено", ""), new Date(generated).toUTCString()).retrieved_at,
  ).toBe(generated);
  const other = row.replace("Примеров", "Другой");
  const reordered = html("261", other + row);
  const original = html("261", row + other);
  expect(JSON.stringify(parse(original))).toBe(JSON.stringify(parse(reordered)));
});
const due = (text: string) => {
  const heading = `<h2>Крайний срок загрузки в систему</h2><p><span>${text}</span><br />
 <span>10:00</span>&nbsp;<span class="abbr">MSK</span></p>`;
  return html().replace("<table>", () => `${heading}<table>`);
};
test("the deadline of a contest is read in Moscow time, an unreadable one does not spoil the page", () => {
  const deadline = Date.parse("2027-01-23T10:00:00+03:00");
  expect(parse(due("23 января 2027")).deadlines).toEqual({ 2401: deadline });
  for (const body of [html(), due("32 января 2027"), due("позже")]) {
    expect(parse(body).deadlines).toEqual({});
    expect(Object.keys(parse(body).contests)).toEqual(["2401"]);
  }
});
test("a deadline keeps its last known value, and a snapshot without deadlines asks for the whole page", async () => {
  const { write, db, shim } = fixture();
  await write({ ...group(0, null), deadlines: { 2401: 1, 2402: 2 } });
  await write({ ...group(1, null), deadlines: { 2401: 3 } });
  const saved = (await readSnapshot(db)).groups["261"];
  expect(saved?.deadlines).toEqual({ 2401: 3, 2402: 2 });
  expect(saved?.etag).toBe('"1"');
  shim.sqlite
    .query("UPDATE aiya_homework_snapshot SET groups_json=?")
    .run(JSON.stringify({ 261: { ...group(1, null), deadlines: undefined } }));
  expect((await readSnapshot(db)).groups["261"]?.etag).toBeNull();
});
test("a full page without an ETag backfills a legacy snapshot once, even at the same time", async () => {
  const { db, shim, write, events } = fixture();
  const page = { ...group(1, "AC"), etag: null, deadlines: { 2401: generated } };
  shim.sqlite
    .query("UPDATE aiya_homework_snapshot SET revision=1, groups_json=?")
    .run(JSON.stringify({ 261: { ...page, deadlines: undefined } }));
  await write({ ...page, retrieved_at: page.retrieved_at - 1 });
  await write({ ...page, contests: group(1, "OK").contests });
  expect((await readSnapshot(db)).revision).toBe(1);
  await write(page);
  await write(page);
  const saved = await readSnapshot(db);
  expect(saved.groups["261"]?.deadlines).toEqual(page.deadlines);
  expect(saved.revision).toBe(2);
  expect(events()).toEqual([]);
});
test("reject ambiguous identity, corrupt markup, unknown statuses and disagreeing minutes", () => {
  for (const body of [
    html("262"),
    html("261", row + row),
    html("261", ""),
    html().replace("ac_0", "wa"),
    html().replace(">11<", ">1<"),
    html().replace("</table>", ""),
    html().split("</body>", 1)[0] ?? "",
    html().replace("Обновлено", ""),
  ]) {
    expect(() => parse(body)).toThrow();
  }
  expect(() => parse(html(), new Date(generated + 60_000).toUTCString())).toThrow();
});
function fixture() {
  const shim = new SqliteD1Shim();
  const db = new TrackedD1(shim.asD1());
  async function write(page: Group) {
    return await persist(db, await readSnapshot(db), { pages: { 261: page }, deadline: Infinity });
  }
  const previous = () =>
    shim.sqlite
      .query("SELECT previous_at FROM aiya_homework_status_events ORDER BY id")
      .values()
      .flat();
  const events = () =>
    shim.sqlite
      .query("SELECT old_status,new_status FROM aiya_homework_status_events ORDER BY id")
      .values();
  return { shim, db, write, events, previous };
}
function group(step: number, status: Status, name = "а"): Group {
  return {
    etag: `"${step}"`,
    retrieved_at: generated + step * 300_000,
    contests: { 2401: { [name]: { 11: status } } },
    deadlines: {},
  };
}
test("changed statuses produce events with the time of the page before, a new student with none", async () => {
  const { write, events, db, previous } = fixture();
  for (const [i, s] of ([null, "AC", "RJ", "AC", "OK", null] as const).entries()) {
    await write(group(i, s));
  }
  await write(group(6, "DQ", "б"));
  await write(group(7, "RJ"));
  await write(group(7, "OK"));
  await write(group(6, "AC"));
  expect((await readSnapshot(db)).revision).toBe(8);
  expect(events()).toEqual([
    [null, "AC"],
    ["AC", "RJ"],
    ["RJ", "AC"],
    ["AC", "OK"],
    ["OK", null],
    // Not in the page before: nobody knows for how long the status has been there.
    [null, "DQ"],
    [null, "RJ"],
  ]);
  expect(previous()).toEqual([...[0, 1, 2, 3, 4].map((i) => group(i, null).retrieved_at), 0, 0]);
});
test("stale writer recalculates transition, missing snapshot and failed insert cannot advance state", async () => {
  const { db, write, shim, events } = fixture();
  await write(group(0, null));
  const stale = await readSnapshot(db);
  await write(group(1, "AC"));
  await persist(db, stale, { pages: { 261: group(2, "OK") }, deadline: Infinity });
  expect(events()).toEqual([
    [null, "AC"],
    ["AC", "OK"],
  ]);
  shim.sqlite.run(
    "CREATE TRIGGER fail BEFORE INSERT ON aiya_homework_status_events BEGIN SELECT RAISE(ABORT,'fail'); END",
  );
  await expect(write(group(3, "RJ"))).rejects.toThrow();
  const saved = await readSnapshot(db);
  expect(saved.groups["261"]).toEqual(group(2, "OK"));
  shim.sqlite.run("DELETE FROM aiya_homework_snapshot");
  await expect(
    persist(db, saved, { pages: { 261: group(3, "RJ") }, deadline: Infinity }),
  ).rejects.toThrow("Missing");
  expect(events()).toHaveLength(2);
});
function many(step: number, status: Status) {
  const page = group(step, status);
  page.contests["2401"] = Object.fromEntries(
    Array.from({ length: 501 }, (_, i) => [String(i), { 1: status }]),
  );
  return page;
}

test("lost commit response never duplicates a multi-page batch", async () => {
  const { write, shim, events } = fixture();
  await write(many(0, null));
  const batch = shim.batch.bind(shim);
  shim.batch = async (stmts) => {
    await batch(stmts);
    throw new Error("response lost");
  };
  await write(many(1, "AC"));
  expect(events()).toHaveLength(501);
});
test("one retry, partial failure, conditional fetch, removing validators and no-op cycle", async () => {
  const { shim, db } = fixture();
  let attempts = 0;
  await synchronize(
    shim.asD1(),
    contestSolutions(async (url) => {
      await Promise.resolve();
      const id = new Request(url).url.split("/", 5)[4];
      return id === "261" && attempts++ === 0
        ? new Response(null, { status: 503 })
        : new Response(html(id), { headers: { etag: '"v1"' } });
    }),
  );
  expect(attempts).toBe(2);
  const validators: (null | string)[] = [];
  await synchronize(
    shim.asD1(),
    contestSolutions(async (url, init) => {
      await Promise.resolve();
      validators.push(new Headers(init?.headers).get("If-None-Match"));
      if (new Request(url).url.endsWith("/261/")) {
        return new Response(null, { status: 429, headers: { "retry-after": "3600" } });
      }
      if (new Request(url).url.endsWith("/262/")) {
        return new Response(html("262"));
      }
      return new Response(null, { status: 304 });
    }),
  );
  expect(validators).toEqual(Array.from({ length: 10 }, () => '"v1"'));
  const state = await readSnapshot(db);
  expect(state.groups["261"]?.etag).toBe('"v1"');
  expect(state.groups["262"]?.etag).toBeNull();
  expect(Object.keys(state.groups)).toHaveLength(10);
  expect(await persist(db, state, { pages: {}, deadline: Infinity })).toBe(0);
  expect(db.telemetry.dbCalls).toBe(1);
});

test("the contest.solutions adapter can read one group without D1", async () => {
  const urls: string[] = [];
  const read = contestSolutions(async (url) => {
    await Promise.resolve();
    urls.push(new Request(url).url);
    return new Response(html("2610"), { headers: { etag: '"v1"' } });
  });
  const result = await read({ group: "2610", etag: null, deadline: Date.now() + 8000 });
  expect(urls).toEqual(["https://contest.solutions/hse/2610/"]);
  expect(result).toEqual({ ...parse(html()), etag: '"v1"' });
});

test("sync accepts a non-HTTP source and isolates a failing group", async () => {
  const { shim, db, events } = fixture();
  await synchronize(
    shim.asD1(),
    answering(() => group(0, null)),
  );
  const seen = new Map<string, null | string>();
  await synchronize(shim.asD1(), async ({ group: id, etag }) => {
    await Promise.resolve();
    seen.set(id, etag);
    if (id === "261") {
      throw new Error("source unavailable");
    }
    if (id === "262") {
      return group(1, "OK", " ");
    }
    return id === "2610" ? group(1, "AC") : null;
  });
  expect(seen.size).toBe(10);
  expect(seen.get("2610")).toBe('"0"');
  const { groups } = await readSnapshot(db);
  expect(groups["261"]).toEqual(group(0, null));
  expect(groups["262"]).toEqual(group(0, null));
  expect(groups["2610"]).toEqual(group(1, "AC"));
  expect(events()).toEqual([[null, "AC"]]);
});

test("corrupt snapshot keys and clocks cannot seed fabricated transitions", async () => {
  const { shim, db, events } = fixture();
  for (const invalid of [
    { ...group(0, null), deadlines: { 2401: "завтра" } },
    { ...group(0, null), deadlines: [] },
    { ...group(0, null), deadlines: { 2401: Number.MAX_SAFE_INTEGER } },
    { ...group(0, null), deadlines: { 2401: 8_640_000_000_000_000 } },
    { ...group(0, null), retrieved_at: -1 },
    group(0, null, "  "),
    { ...group(0, null), contests: { bad: { a: { 1: null } } } },
    { ...group(0, null), contests: { 2401: { a: { x: null } } } },
  ]) {
    shim.sqlite
      .query("UPDATE aiya_homework_snapshot SET revision=1, groups_json=?")
      .run(JSON.stringify({ 261: invalid }));
    await expect(readSnapshot(db)).rejects.toThrow("Invalid AIYA snapshot");
  }
  expect(events()).toHaveLength(0);
});

test("a broken validator triggers a full fetch without losing the previous status", async () => {
  const { shim, db, events } = fixture();
  const prior = parse(html());
  shim.sqlite
    .query("UPDATE aiya_homework_snapshot SET revision=1, groups_json=?")
    .run(JSON.stringify({ 261: { ...prior, etag: '"bad\r\nvalue"' } }));
  const snapshot = await readSnapshot(db);
  expect(snapshot.groups["261"]?.etag).toBeNull();
  const sent: (null | string)[] = [];
  await synchronize(
    shim.asD1(),
    contestSolutions(async (url, init) => {
      await Promise.resolve();
      const id = new Request(url).url.split("/", 5)[4];
      if (id === "261") {
        sent.push(new Headers(init?.headers).get("If-None-Match"));
      }
      return new Response(html(id).replace("02:20", "02:25").replace("ac_0", "ok"), {
        headers: { etag: 'W/"v2"' },
      });
    }),
  );
  expect(sent).toEqual([null]);
  expect(events()).toEqual([["AC", "OK"]]);
  expect((await readSnapshot(db)).groups["261"]?.etag).toBe('W/"v2"');
});
