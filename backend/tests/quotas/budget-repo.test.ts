import { expect, test } from "bun:test";

import { TrackedD1 } from "../../src/db";
import { readBudgetSnapshot } from "../../src/quotas/budget-repo";
import { DAY_MS, HOUR_MS, WEEK_MS } from "../../src/quotas/time";
import { SqliteD1Shim } from "../support/d1";

const now = 200 * HOUR_MS;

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
