import { expect, test } from "bun:test";

import type { Env } from "../../src/types";

import { handleGetThread } from "../../src/chat/thread-route";
import { mintBrowserToken } from "../../src/crypto";
import { TrackedD1 } from "../../src/db";
import { defined } from "../../src/defined";
import { SqliteD1Shim } from "../support/d1";

test("the owner can read earlier messages by sequence and see the first question until a topic exists", async () => {
  const shim = new SqliteD1Shim();
  const env = {
    DB: shim.asD1(),
    ALLOWED_ORIGINS: "",
    BROWSER_TOKEN_SECRET: "test-browser",
    TELEGRAM_CLIENT_ID: "123",
    ARCHIVE_BUCKET: {},
  } as Env;
  const { browserId, browserToken } = await mintBrowserToken(env.BROWSER_TOKEN_SECRET);
  shim.sqlite
    .query(
      "INSERT INTO chat_threads (id,title,browser_id,created_at,updated_at) VALUES ('t','',?,1,1)",
    )
    .run(browserId);
  const insert = shim.sqlite.query(
    "INSERT INTO chat_messages (id,thread_id,seq,role,status,content_tex,course,doc_id,created_at,updated_at) VALUES (?,'t',?,?,'done',?,'','',1,1)",
  );
  for (let seq = 1; seq <= 54; seq++) {
    insert.run(String(seq), seq, seq % 2 === 0 ? "assistant" : "user", `Сообщение ${seq}`);
  }
  const read = async (cursor: string, token = browserToken) => {
    const url = new URL(`https://example.test/v1/thread?threadId=t${cursor}`);
    const res = await handleGetThread(
      env,
      new TrackedD1(env.DB),
      new Request(url, { headers: { "X-Browser-Token": token } }),
      url,
      null,
    );
    expect(res.status).toBe(200);
    return res.body as {
      thread: null | { title: string; beforeSeq: null | number; messages: { seq: number }[] };
    };
  };
  const latest = defined((await read("")).thread);
  expect(latest.messages[0]?.seq).toBe(5);
  expect(latest.beforeSeq).toBe(5);
  expect(latest.title).toBe("Сообщение 1");
  const older = defined((await read("&beforeSeq=5")).thread);
  expect(older.messages.map((m) => m.seq)).toEqual([1, 2, 3, 4]);
  expect(older.beforeSeq).toBeNull();
  const stranger = await mintBrowserToken(env.BROWSER_TOKEN_SECRET);
  expect((await read("&beforeSeq=5", stranger.browserToken)).thread).toBeNull();
});

test("a malformed history cursor is refused, not taken for the first page", async () => {
  const env = { DB: new SqliteD1Shim().asD1(), BROWSER_TOKEN_SECRET: "test-browser" } as Env;
  const { browserToken } = await mintBrowserToken(env.BROWSER_TOKEN_SECRET);
  const statusOf = async (query: string) => {
    const url = new URL(`https://example.test/v1/thread?${query}`);
    const request = new Request(url, { headers: { "X-Browser-Token": browserToken } });
    return (await handleGetThread(env, new TrackedD1(env.DB), request, url, null)).status;
  };
  for (const value of ["abc", "0", "", "1.5", "9007199254740992", "9".repeat(400)]) {
    expect(await statusOf(`beforeUpdatedAt=${value}`)).toBe(400);
    expect(await statusOf(`threadId=t&beforeSeq=${value}`)).toBe(400);
  }
  expect(await statusOf("beforeSeq=5")).toBe(400);
  expect(await statusOf("beforeUpdatedAt=9007199254740991")).toBe(200);
});

test("an invalid supplied account session cannot return a guest history", async () => {
  const env = { DB: new SqliteD1Shim().asD1(), BROWSER_TOKEN_SECRET: "test-browser" } as Env;
  const { browserToken } = await mintBrowserToken(env.BROWSER_TOKEN_SECRET);
  const url = new URL("https://example.test/v1/thread?threadId=chosen");
  const response = await handleGetThread(
    env,
    new TrackedD1(env.DB),
    new Request(url, { headers: { "X-Browser-Token": browserToken } }),
    url,
    "expired",
  );
  expect(response.status).toBe(401);
  expect(response.body.code).toBe("session_expired");
});
