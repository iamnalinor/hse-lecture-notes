import { expect, test } from "bun:test";

import type { FetchLike } from "../../src/types";

import { alertFailingGroups } from "../../src/aiya/alert";
import { TrackedD1 } from "../../src/db";
import { answering } from "../support/async";
import { SqliteD1Shim } from "../support/d1";

const HOUR = 3_600_000;
const start = Date.now();

function fixture() {
  const db = new TrackedD1(new SqliteD1Shim().asD1());
  const stored = new Map<string, unknown>();
  const storage = {
    get: async (key: string) => await Promise.resolve(stored.get(key)),
    put: async (key: string, value: unknown) => {
      stored.set(key, value);
      await Promise.resolve();
    },
  };
  const sent: string[] = [];
  const env = { OWNER_TELEGRAM_ID: "42", TELEGRAM_BOT_TOKEN: "test" };
  const poll = async (hour: number, groups: readonly string[]) => {
    const fetcher: FetchLike = answering((_input, init) => {
      sent.push(init?.body as string);
      return Response.json({ ok: true });
    });
    const failed = groups.map((group) => ({ group, reason: "http_503" }));
    await alertFailingGroups(env, { db, storage }, failed, { fetcher, now: start + hour * HOUR });
  };
  return { poll, sent };
}

test("the owner hears of a homework page that keeps failing, once in a while", async () => {
  const { poll, sent } = fixture();
  await poll(0, ["261"]);
  await poll(2, ["261", "262"]);
  expect(sent).toEqual([]);
  await poll(3, ["261", "262"]);
  await poll(4, ["261", "262"]);
  expect(sent).toHaveLength(1);
  expect(sent[0]).toContain("261: http_503");
  expect(sent[0]).not.toContain("262");
});

test("a page that was read again starts anew", async () => {
  const { poll, sent } = fixture();
  await poll(0, ["261"]);
  await poll(1, []);
  await poll(3, ["261"]);
  await poll(5, ["261"]);
  expect(sent).toEqual([]);
});
