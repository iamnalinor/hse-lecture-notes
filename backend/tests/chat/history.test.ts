import { expect, spyOn, test } from "bun:test";

import type { LlmInputItem, TurnContextSnapshot } from "../../src/types";

import { prepareTurnContext, selectHistoryWindow } from "../../src/chat/history";
import { TrackedD1 } from "../../src/db";
import { defined } from "../../src/defined";
import { SqliteD1Shim } from "../support/d1";

const message = (role: "assistant" | "user", text: string): LlmInputItem => ({
  type: "message",
  role,
  content: [{ type: role === "user" ? "input_text" : "output_text", text }],
});
const current: TurnContextSnapshot = {
  version: 1,
  contextItems: [],
  userItem: message("user", "now"),
  currentDocOrder: 0,
};
test("a long chat of short messages is limited by size only, not by their count", () => {
  const exchanges = Array.from({ length: 40 }, (_, i) => ({
    logicalMessages: 2,
    items: [message("user", `q${i}`), message("assistant", `a${i}`)],
  }));
  const w = selectHistoryWindow(exchanges, current, { maxHistoryChars: 50_000 });
  expect(w.logicalMessages).toBe(81);
  expect(w.limitReached).toBe(false);
  expect(w.trimmed).toBe(false);
  expect(JSON.stringify(w.items)).toContain('"q0"');
  expect(w.items.at(-1)).toEqual(current.userItem);
});
test("window keeps whole recent exchanges when the size runs out", () => {
  const exchanges = Array.from({ length: 8 }, (_, i) => ({
    logicalMessages: 2,
    items: [message("user", `q${i}`), message("assistant", `a${i}`.padEnd(200, "."))],
  }));
  const w = selectHistoryWindow(exchanges, current, { maxHistoryChars: 1000 });
  expect(w.limitReached).toBe(true);
  expect(w.trimmed).toBe(true);
  expect(JSON.stringify(w.items)).not.toContain('"q0"');
  expect(JSON.stringify(w.items)).toContain('"q7"');
  expect(w.serializedChars).toBeLessThanOrEqual(1000);
});
test("serialization includes hidden items; oversized old exchange drops whole", () => {
  const w = selectHistoryWindow(
    [
      {
        logicalMessages: 2,
        items: [message("user", "x".repeat(2000)), message("assistant", "a")],
      },
    ],
    current,
    { maxHistoryChars: 500 },
  );
  expect(w.items).toEqual([current.userItem]);
  expect(w.serializedChars).toBe(JSON.stringify(w.items).length);
  expect(w.limitReached).toBe(true);
});
test("exact character threshold latches low and oversized question is rejected", () => {
  const n = JSON.stringify([current.userItem]).length;
  expect(selectHistoryWindow([], current, { maxHistoryChars: n }).limitReached).toBe(true);
  expect(() => selectHistoryWindow([], current, { maxHistoryChars: n - 1 })).toThrow(
    "context_too_large",
  );
});
test("preparation freezes context and preserves original snapshot on retry", async () => {
  const db = new TrackedD1(new SqliteD1Shim().asD1());
  const prepared = await prepareTurnContext(db, {
    threadId: null,
    course: "math",
    docId: "d",
    questionText: "question",
    quote: null,
    createdAt: 1_700_000_000_000,
    generatedTitle: "Private conversation title",
    route: { provider: "openai", model: "m", effort: "low" },
    limits: { maxHistoryChars: 50_000 },
  });
  expect(JSON.stringify(prepared.snapshot.contextItems)).not.toContain(
    "Private conversation title",
  );
  expect(prepared.history.logicalMessages).toBe(1);
  expect(prepared.history.items.at(-1)).toEqual(prepared.snapshot.userItem);
  expect(prepared.snapshot.contextItems[0]?.type).toBe("message");
});

test("replays compatible reasoning and full tool pairs, falls back whole exchange on model change", async () => {
  const { admitRunAtomic } = await import("../../src/quotas/admit");
  const { didFinalizeRunAtomically } = await import("../../src/quotas/finalize");
  const { default: defaults } = await import("../../policy.json");
  const shim = new SqliteD1Shim(),
    db = new TrackedD1(shim.asD1());
  const params = {
    env: { LLM_PROVIDER: "openai" },
    axes: {
      tier: "guest" as const,
      telegramId: null,
      browserId: "b",
      ipAddress: "i",
      fingerprint: "",
    },
    clientRequestId: "a",
    payloadHash: "a",
    threadId: null,
    course: "",
    docId: "",
    questionText: "q",
    quote: null,
  };
  const first = await admitRunAtomic(db, defaults, params);
  if (first.kind !== "admitted") {
    throw new Error(first.kind);
  }
  const items: LlmInputItem[] = [
    { type: "reasoning", encrypted_content: "OPAQUE" },
    {
      type: "function_call",
      call_id: "c",
      name: "read_document",
      arguments: '{"course":"math"}',
    },
    { type: "function_call_output", call_id: "c", output: "{}" },
    message("assistant", "answer"),
  ];
  await didFinalizeRunAtomically(db, {
    runId: first.runId,
    finalStatus: "done",
    messageStatus: "done",
    contentTex: "answer",
    actualCostMicros: 1,
    isCostUncertain: false,
    agentItemsJson: JSON.stringify({
      version: 1,
      complete: true,
      provenance: first.preparedContext.provenance,
      items,
    }),
  });
  const args = {
    threadId: first.threadId,
    course: "",
    docId: "",
    questionText: "next",
    quote: null,
    createdAt: Date.now(),
    generatedTitle: null,
    route: {
      provider: first.preparedContext.provenance.provider,
      model: defaults.buckets.low.model,
      effort: defaults.buckets.low.effort,
    },
    limits: defaults,
  };
  const same = await prepareTurnContext(db, args);
  expect(JSON.stringify(same.history.items)).toContain("OPAQUE");
  const changed = await prepareTurnContext(db, {
    ...args,
    route: { ...args.route, model: "another" },
  });
  expect(JSON.stringify(changed.history.items)).not.toContain("OPAQUE");
  expect(JSON.stringify(changed.history.items)).not.toContain("function_call");
  expect(JSON.stringify(changed.history.items)).toContain('"text":"answer"');
  expect(
    (
      shim.sqlite
        .query("SELECT agent_items_json FROM chat_messages WHERE id=?")
        .get(first.assistantMessageId) as { agent_items_json: string }
    ).agent_items_json,
  ).toContain("OPAQUE");
  // Even a compatible chain can exceed the SQL read bound. Preserve the small
  // visible exchange rather than loading opaque ciphertext or dropping its answer.
  shim.sqlite.query("UPDATE chat_messages SET agent_items_json=? WHERE id=?").run(
    JSON.stringify({
      version: 1,
      complete: true,
      provenance: first.preparedContext.provenance,
      items: [{ type: "reasoning", encrypted_content: "x".repeat(60_000) }, ...items.slice(1)],
    }),
    first.assistantMessageId,
  );
  const oversizedCompatible = await prepareTurnContext(db, args);
  expect(JSON.stringify(oversizedCompatible.history.items)).toContain('"text":"answer"');
  expect(JSON.stringify(oversizedCompatible.history.items)).not.toContain("encrypted_content");
  expect(oversizedCompatible.history.serializedChars).toBeLessThan(defaults.maxHistoryChars);
  const retry = await prepareTurnContext(db, {
    ...args,
    retryAssistantMessageId: first.assistantMessageId,
    course: "changed",
    docId: "changed",
    createdAt: 0,
  });
  expect(retry.snapshot).toEqual(first.preparedContext.snapshot);
  // Pre-rollout snapshots encoded the generated topic in a developer message.
  const legacy = structuredClone(first.preparedContext.snapshot);
  const state = legacy.contextItems[0];
  if (state?.type !== "message") {
    throw new Error("missing context");
  }
  defined(state.content[0]).text = defined(state.content[0]).text.replace(
    '{"page":',
    '{"title":"Old private topic","page":',
  );
  shim.sqlite
    .query("UPDATE chat_messages SET prompt_context_json=? WHERE id=?")
    .run(JSON.stringify(legacy), first.userMessageId);
  const replay = await prepareTurnContext(db, {
    ...args,
    retryAssistantMessageId: first.assistantMessageId,
  });
  expect(JSON.stringify(replay.history.items)).not.toContain("Old private topic");
  expect(retry.history.logicalMessages).toBe(1);
});

for (const status of ["done", "stopped", "incomplete"]) {
  test(`oversized ${status} envelope retains bounded visible fallback`, async () => {
    const shim = new SqliteD1Shim(),
      db = new TrackedD1(shim.asD1());
    shim.sqlite.run(
      "INSERT INTO chat_threads(id,title,browser_id,created_at,updated_at) VALUES ('t','T','b',1,1)",
    );
    const insert = shim.sqlite.query(
      "INSERT INTO chat_messages(id,thread_id,seq,role,status,content_tex,course,doc_id,created_at,updated_at,agent_items_json) VALUES (?, 't', ?, ?, 'done', ?, '', '', 1, 1, ?)",
    );
    insert.run("u", 1, "user", "old question", null);
    insert.run(
      "a",
      2,
      "assistant",
      "old answer",
      JSON.stringify({
        version: 1,
        complete: true,
        items: [{ type: "reasoning", encrypted_content: "x".repeat(60_000) }],
      }),
    );
    shim.sqlite.query("UPDATE chat_messages SET status=? WHERE id='a'").run(status);
    const result = await prepareTurnContext(db, {
      threadId: "t",
      course: "",
      docId: "",
      questionText: "new",
      quote: null,
      createdAt: 1,
      generatedTitle: null,
      route: { provider: "openai", model: "m", effort: "low" },
      limits: { maxHistoryChars: 50_000 },
    });
    expect(result.history.logicalMessages).toBe(3);
    expect(JSON.stringify(result.history.items)).toContain("old answer");
    expect(JSON.stringify(result.history.items)).not.toContain("encrypted_content");
    expect(result.history.serializedChars).toBeLessThan(50_000);
  });
}

test("a long thread hashes only the exchanges that can fit in the window", async () => {
  const crypto = await import("../../src/crypto");
  const shim = new SqliteD1Shim(),
    db = new TrackedD1(shim.asD1());
  shim.sqlite.run(
    "INSERT INTO chat_threads(id,title,browser_id,created_at,updated_at) VALUES ('t','T','b',1,1)",
  );
  const insert = shim.sqlite.query(
    "INSERT INTO chat_messages(id,thread_id,seq,role,status,content_tex,course,doc_id,created_at,updated_at,agent_items_json) VALUES (?, 't', ?, ?, 'done', ?, '', '', 1, 1, ?)",
  );
  const route = { provider: "openai", model: "m", effort: "low" } as const;
  const envelope = JSON.stringify({
    version: 1,
    complete: true,
    provenance: {
      ...route,
      promptVersion: "chat-v8",
      toolsVersion: "tools-v4",
      inputPrefixHash: "stale",
    },
    items: [],
  });
  for (let i = 0; i < 90; i++) {
    insert.run(`u${i}`, 2 * i + 1, "user", `q${i} `.padEnd(2000, "."), null);
    insert.run(`a${i}`, 2 * i + 2, "assistant", `a${i} `.padEnd(2000, "."), envelope);
  }
  const hash = spyOn(crypto, "sha256Hex");
  try {
    const result = await prepareTurnContext(db, {
      threadId: "t",
      course: "",
      docId: "",
      questionText: "new",
      quote: null,
      createdAt: 1,
      generatedTitle: null,
      route,
      limits: { maxHistoryChars: 20_000 },
    });
    const text = JSON.stringify(result.history.items);
    expect(text).toContain("a89 ");
    expect(text).not.toContain("q80 ");
    expect(result.history.limitReached).toBe(true);
    expect(result.history.trimmed).toBe(true);
    expect(result.history.serializedChars).toBeLessThanOrEqual(20_000);
    // About 4 exchanges fit; without the cut-off all 90 would be hashed, some of them twice.
    expect(hash.mock.calls.length).toBeLessThan(15);
  } finally {
    hash.mockRestore();
  }
});

test.each([0, 110])("history reads past one page with %i refused exchanges", async (refusals) => {
  const shim = new SqliteD1Shim();
  shim.sqlite.run(
    "INSERT INTO chat_threads(id,title,browser_id,created_at,updated_at) VALUES ('t','T','b',1,1)",
  );
  const insert = shim.sqlite.query(
    "INSERT INTO chat_messages(id,thread_id,seq,role,status,content_tex,course,doc_id,created_at,updated_at) VALUES (?, 't', ?, ?, ?, ?, '', '', 1, 1)",
  );
  const refuse = shim.sqlite.query(`INSERT INTO usage_runs
    (id, owner_key, client_request_id, payload_hash, thread_id, user_message_id, assistant_message_id,
     created_at, updated_at, expires_at, status, tier, quota_bucket, model, reasoning_effort,
     browser_id, ip_address, fingerprint, error_code)
    VALUES (?, '', ?, '', 't', ?, ?, 1, 1, 1, 'error', 'guest', 'low', '', 'low', '', '', '', 'upstream_refusal')`);
  for (let i = 0; i < 101 + refusals; i++) {
    insert.run(`u${i}`, 2 * i + 1, "user", "done", `q${i}`);
    insert.run(`a${i}`, 2 * i + 2, "assistant", i >= 101 ? "error" : "done", `a${i}`);
    if (i >= 101) {
      refuse.run(i, i, `u${i}`, `a${i}`);
    }
  }
  const { history } = await prepareTurnContext(new TrackedD1(shim.asD1()), {
    threadId: "t",
    course: "",
    docId: "",
    questionText: "new",
    quote: null,
    createdAt: 1,
    generatedTitle: null,
    route: { provider: "openai", model: "m", effort: "low" },
    limits: { maxHistoryChars: 50_000 },
  });
  expect(history.logicalMessages).toBe(203);
  expect(JSON.stringify(history.items)).toContain("q0");
  expect(history.limitReached).toBe(false);
  expect(history.trimmed).toBe(false);
});
