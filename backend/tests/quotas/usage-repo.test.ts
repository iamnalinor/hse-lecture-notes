import { expect, spyOn, test } from "bun:test";

import { TrackedD1 } from "../../src/db";
import { DAY_MS, HOUR_MS } from "../../src/quotas/time";
import { dayWindow, identityQuotaGuard, rateWindow } from "../../src/quotas/usage-repo";
import { SqliteD1Shim } from "../support/d1";

const now = 200 * HOUR_MS;

test("fingerprint windows and admission count across buckets and end exactly at the cutoff", async () => {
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
  run(DAY_MS, "done", "low");
  run(DAY_MS - 1, "done", "high");
  run(60_000, "done", "low");
  run(59_999, "error", "low");
  run(10, "done", "high");
  insert.run(5, 5, now - 5, "done", "low", "");
  const guard = identityQuotaGuard([["fingerprint", "fp"]], "low", 4, 3, now);
  const admit = async () =>
    await db.first(db.prepare(`SELECT ${guard.sql} AS allowed`).bind(...guard.bindings));
  expect(await db.first(rateWindow(db, "fingerprint", "fp", now - 60_000, 2))).toEqual({
    cnt: 2,
    oldest: now - 59_999,
  });
  expect(await db.first(dayWindow(db, "fingerprint", "fp", null, now - DAY_MS, 3))).toEqual({
    cnt: 3,
    oldest: now - DAY_MS + 1,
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
