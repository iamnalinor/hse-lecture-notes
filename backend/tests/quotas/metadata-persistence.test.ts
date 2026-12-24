import { expect, test } from "bun:test";

import defaults from "../../policy.json";
import { didPersistRunTopic } from "../../src/chat/thread-repo";
import { TrackedD1 } from "../../src/db";
import { admitRunAtomic } from "../../src/quotas/admit";
import { didFinalizeRunAtomically } from "../../src/quotas/finalize";
import { SqliteD1Shim } from "../support/d1";

test("metadata is atomic with settlement and only winning done publishes changes", async () => {
  const shim = new SqliteD1Shim(),
    db = new TrackedD1(shim.asD1());
  const run = await admitRunAtomic(db, defaults, {
    env: {},
    axes: { tier: "guest", telegramId: null, browserId: "b", ipAddress: "i", fingerprint: "" },
    clientRequestId: "r",
    payloadHash: "h",
    threadId: null,
    course: "",
    docId: "",
    questionText: "q",
    quote: null,
  });
  if (run.kind !== "admitted") {
    throw new Error(run.kind);
  }
  expect(await didPersistRunTopic(db, run.runId, "Title")).toBe(true);
  const input = {
    runId: run.runId,
    finalStatus: "done" as const,
    messageStatus: "done" as const,
    contentTex: "answer",
    metadata: { suggestion: "What next?" },
    actualCostMicros: 10,
    isCostUncertain: false,
  };
  shim.sqlite.run(
    "CREATE TRIGGER fail_settle BEFORE UPDATE ON budget_reserves BEGIN SELECT RAISE(ABORT, 'injected'); END",
  );
  await expect(didFinalizeRunAtomically(db, input)).rejects.toThrow("injected");
  expect(shim.sqlite.query("SELECT generated_title FROM chat_threads").get()).toEqual({
    generated_title: "Title",
  });
  expect(
    shim.sqlite.query("SELECT suggestion,status FROM chat_messages WHERE role='assistant'").get(),
  ).toEqual({ suggestion: null, status: "running" });
  shim.sqlite.run("DROP TRIGGER fail_settle");
  const settled = await Promise.all([
    didFinalizeRunAtomically(db, input),
    didFinalizeRunAtomically(db, { ...input, metadata: { suggestion: null } }),
  ]);
  expect(settled.toSorted((isLeft, isRight) => Number(isLeft) - Number(isRight))).toEqual([
    false,
    true,
  ]);
  expect(
    shim.sqlite.query("SELECT generated_title,context_revision FROM chat_threads").get(),
  ).toEqual({ generated_title: "Title", context_revision: 3 });
  expect(
    shim.sqlite.query("SELECT suggestion FROM chat_messages WHERE role='assistant'").get(),
  ).toEqual({ suggestion: "What next?" });
  expect(await didPersistRunTopic(db, run.runId, "Late")).toBe(false);
});
