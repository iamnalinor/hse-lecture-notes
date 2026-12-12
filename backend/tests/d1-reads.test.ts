import { expect, spyOn, test } from "bun:test";

import { courseContextExists, readDocumentBody, readDocumentWithIntro } from "../src/course-repo";
import { TrackedD1 } from "../src/db";
import { readBudgetSnapshot } from "../src/quotas";
import { DAY_MS, HOUR_MS, WEEK_MS } from "../src/quotas/time";
import { dayWindow, identityQuotaGuard, rateWindow } from "../src/quotas/usage-repo";
import { SqliteD1Shim } from "./d1-shim";

const now = 200 * HOUR_MS;

test("fingerprint windows and admission count across buckets and include the cutoff", async () => {
  const shim = new SqliteD1Shim();
  const db = new TrackedD1(shim.asD1());
  const insert = shim.sqlite.query(`INSERT INTO usage_runs
    (id, owner_key, client_request_id, payload_hash, thread_id, user_message_id, assistant_message_id,
     created_at, updated_at, expires_at, status, tier, quota_bucket, model, reasoning_effort,
     browser_id, ip_address, fingerprint)
    VALUES (?, '', ?, '', '', '', '', ?, 0, 0, ?, 'guest', ?, '', 'low', '', '', ?)`);
  function run(age: number, status: string, bucket: string) {
    insert.run(age, age, now - age, status, bucket, "fp");
  }
  run(DAY_MS + 1, "done", "low");
  run(DAY_MS, "done", "high");
  run(60_001, "done", "low");
  run(60_000, "error", "low");
  run(10, "done", "high");
  insert.run(5, 5, now - 5, "done", "low", "");
  const guard = identityQuotaGuard([["fingerprint", "fp"]], "low", 4, 3, now);
  const admit = async () =>
    await db.first(db.prepare(`SELECT ${guard.sql} AS allowed`).bind(...guard.bindings));
  expect(await db.first(rateWindow(db, "fingerprint", "fp", now - 60_000, 2))).toEqual({
    cnt: 2,
    oldest: now - 60_000,
  });
  expect(await db.first(dayWindow(db, "fingerprint", "fp", null, now - DAY_MS, 3))).toEqual({
    cnt: 3,
    oldest: now - DAY_MS,
  });
  expect(await db.first(dayWindow(db, "fingerprint", "", null, now - DAY_MS, 1))).toEqual({
    cnt: 1,
    oldest: now - 5,
  });
  expect(await db.first(rateWindow(db, "fingerprint", "missing", now - 60_000, 1))).toEqual({
    cnt: 0,
    oldest: null,
  });
  expect(await admit()).toEqual({ allowed: 1 });
  run(1, "done", "high");
  expect(await admit()).toEqual({ allowed: 0 });
});

test("both halves of each fingerprint window and both admission counters use the partial index", async () => {
  const shim = new SqliteD1Shim();
  const db = new TrackedD1(shim.asD1());
  spyOn(db, "prepare").mockImplementation((sql) => shim.prepare(`EXPLAIN QUERY PLAN ${sql}`));
  const guard = identityQuotaGuard([["fingerprint", "fp"]], "low", 4, 3, now);
  for (const statement of [
    rateWindow(db, "fingerprint", "fp", now - 60_000, 2),
    dayWindow(db, "fingerprint", "fp", null, now - DAY_MS, 3),
    db.prepare(`SELECT ${guard.sql}`).bind(...guard.bindings),
  ]) {
    const plan = await db.all<{ detail: string }>(statement);
    expect(
      plan.results.filter(({ detail }) => detail.includes("idx_usage_runs_fp")).length,
    ).toBeGreaterThanOrEqual(2);
  }
});

test("point reads resolve shared document ids in outline order, independent of insertion order", async () => {
  const shim = new SqliteD1Shim();
  const db = new TrackedD1(shim.asD1());
  shim.sqlite.run(`INSERT INTO course_documents
    (id, course, doc_kind, doc_id, title, outline_json, body_tex, content_hash, updated_at)
    VALUES ('b', 'c', 'prep', 'same', '', '[]', 'later', '', 0),
           ('a', 'c', 'lecture', 'same', '', '[]', 'first', '', 0)`);
  expect(await courseContextExists(db, "c", "same")).toBe(true);
  expect(await courseContextExists(db, "other", "same")).toBe(false);
  expect(await readDocumentBody(db, "c", "same")).toEqual({ body_tex: "first" });
  expect(await readDocumentWithIntro(db, "c", "same")).toMatchObject({
    doc_kind: "lecture",
    introduction: "first",
  });
  expect(await readDocumentBody(db, "c", "absent")).toBeNull();
});

test("one hourly scan includes both boundary hours and keeps reserves separate", async () => {
  const shim = new SqliteD1Shim();
  const db = new TrackedD1(shim.asD1());
  expect(await readBudgetSnapshot(db, now)).toEqual({
    globalActual7d: 0,
    guestActual24h: 0,
    globalReserved: 0,
    guestReserved: 0,
  });
  expect(db.telemetry.snapshot()).toMatchObject({ db_calls: 1, sql_statements: 2 });
  shim.sqlite.run(
    `UPDATE budget_reserves SET global_reserved_micros = 7, guest_reserved_micros = 3`,
  );
  shim.sqlite.run(`INSERT INTO budget_hourly VALUES
      (${now - WEEK_MS - HOUR_MS}, 1000, 900, 0),
      (${now - WEEK_MS}, 100, 90, 0),
      (${now - DAY_MS - HOUR_MS}, 10, 9, 0),
      (${now - DAY_MS}, 5, 4, 0),
      (${now}, 2, 1, 0)`);
  expect(await readBudgetSnapshot(db, now + 123)).toEqual({
    globalActual7d: 117,
    guestActual24h: 5,
    globalReserved: 7,
    guestReserved: 3,
  });
});
