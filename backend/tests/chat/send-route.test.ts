import { expect, test } from "bun:test";

import type { Env } from "../../src/types";

import { handleAllowance } from "../../src/allowance/legacy";
import { postMessage } from "../../src/chat/send-route";
import { TrackedD1 } from "../../src/db";
import { defined } from "../../src/defined";
import { answering } from "../support/async";
import { SqliteD1Shim } from "../support/d1";
import { makeTestEnv } from "../support/env";

test("only a newly admitted HTTP question allocates a ChatRunner", async () => {
  type Frame = { type: string; runId: string; replayed: boolean; threadId: string };
  await Promise.resolve();
  const shim = new SqliteD1Shim();
  const db = new TrackedD1(shim.asD1());
  const env = makeTestEnv(shim.asD1());
  const allocations: string[] = [];
  env.CHAT_RUNNER = {
    idFromName: (runId: string) => runId,
    get: (runId: string) => {
      allocations.push(runId);
      return {
        startMessage: answering(() => {
          throw new Error("RPC disconnected");
        }),
      };
    },
  } as unknown as Env["CHAT_RUNNER"];
  const issue = await handleAllowance(
    { body: { turnstileToken: "fixture" }, db, env, request: new Request("https://site.test") },
    { turnstileVerifier: answering(() => ({ ok: true })) },
  );
  const frame = {
    type: "send",
    text: "Вопрос",
    course: "",
    docId: "",
    clientRequestId: "once",
    allowanceToken: issue.body.allowanceToken,
    browserToken: issue.body.browserToken,
    sessionToken: null,
  };
  const send = async (changes: Record<string, unknown>) =>
    await postMessage(
      env,
      { db, defer: () => undefined },
      new Request("https://site.test/v1/messages", {
        method: "POST",
        body: JSON.stringify({ ...frame, ...changes }),
      }),
    );
  expect((await send({ browserToken: "missing" })).status).toBe(401);
  expect((await send({ allowanceToken: "missing" })).status).toBe(401);
  const invalid = await send({ text: 123 });
  expect(invalid.status).toBe(400);
  expect(await invalid.json()).toMatchObject({
    code: "invalid_frame",
    message: "Не удалось прочитать сообщение. Обнови страницу и попробуй ещё раз.",
  });
  expect((await send({ text: "ы".repeat(21_000) })).status).toBe(413);
  expect(allocations).toHaveLength(0);
  const accepted = await send({});
  expect(accepted.status).toBe(200);
  expect(allocations).toHaveLength(1);
  // A lost RPC acknowledgement returns the admitted run for polling rather than starting it twice.
  const accepting = await accepted.text();
  const first = JSON.parse(defined(accepting.trim().split("\n", 1)[0])) as Frame;
  expect(first).toMatchObject({ type: "meta", replayed: true, runId: allocations[0] });
  const duplicate = await send({});
  const replay = (await duplicate.text())
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line) as Frame);
  expect(replay.map((f) => [f.type, f.runId, f.replayed])).toEqual([
    ["meta", defined(allocations[0]), true],
    ["done", defined(allocations[0]), true],
  ]);
  expect((await send({ text: "Новый текст со старым идентификатором" })).status).toBe(409);
  expect((await send({ clientRequestId: "second" })).status).toBe(429);
  expect(allocations).toHaveLength(1);
});
