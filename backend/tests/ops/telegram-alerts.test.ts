import { expect, test } from "bun:test";

import { TrackedD1 } from "../../src/db";
import { sendOwnerAlert } from "../../src/ops/telegram-alerts";
import { SqliteD1Shim } from "../support/d1";

test("failed alert retries after a short lease and confirmed alerts share an atomic cooldown", async () => {
  const db = new TrackedD1(new SqliteD1Shim().asD1());
  const env = { TELEGRAM_BOT_TOKEN: "test", OWNER_TELEGRAM_ID: "1" };
  let calls = 0;
  const pending = Promise.withResolvers<Response>();
  const send = (now: number) =>
    sendOwnerAlert(env, db, "lastWeeklyWarnAt", "warning", now, async () => {
      calls++;
      return calls === 1 ? pending.promise : Response.json({ ok: true });
    });
  const now = Date.now();
  const first = send(now);
  expect(await send(now + 1)).toBe(false);
  pending.resolve(new Response(null, { status: 503 }));
  expect(await first).toBe(false);
  expect(await send(now + 30_000)).toBe(false);
  expect(await send(now + 65_000)).toBe(true);
  expect(await send(now + 5 * 3_600_000)).toBe(false);
  expect(calls).toBe(2);
});
