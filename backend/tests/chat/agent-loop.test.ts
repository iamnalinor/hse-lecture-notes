import { expect, test } from "bun:test";

import type { ChatStreamFrame, LlmProvider } from "../../src/types";

import { executeAgentRun } from "../../src/chat/agent-loop";
import { isValidAssistantQuote } from "../../src/chat/quote-validation";
import { TrackedD1 } from "../../src/db";
import { admitRunAtomic } from "../../src/quotas/admit";
import { readBudgetSnapshot } from "../../src/quotas/budget-repo";
import { loadPolicy } from "../../src/quotas/policy";
import { SqliteD1Shim } from "../support/d1";
import { makeTestEnv } from "../support/env";

test.each([true, false])(
  "executeAgentRun persists final completion state (completed=%s) and cost",
  async (completed) => {
    const shim = new SqliteD1Shim();
    const db = new TrackedD1(shim.asD1());
    const env = makeTestEnv(shim.asD1());
    const now = Date.parse("2026-11-24T21:15:00Z");

    await db.run(
      db
        .prepare(
          "INSERT INTO course_blocks (id, course, doc_kind, doc_id, doc_order, block_order, block_kind, anchor_id, title, statement_tex, proof_tex, lemmas, content_hash, vectorized, updated_at) VALUES ('thm:1', 'discrete', 'lecture', '01', 1, 1, 'theorem', 'thm:1', 'Теорема 1', 'Формулировка теоремы 1.', 'Док-во 1.', 'теорем', 'h', 0, ?)",
        )
        .bind(now),
    );

    await db.run(
      db.prepare(
        "UPDATE service_config SET value_json = json_set(value_json, '$.buckets.low.model', 'gpt-6.1-terra', '$.buckets.low.effort', 'high') WHERE key = 'policy'",
      ),
    );
    const policy = await loadPolicy(db);
    const adm = await admitRunAtomic(db, policy, {
      env,
      axes: {
        tier: "guest",
        telegramId: null,
        browserId: "br_loop",
        ipAddress: "192.0.2.5",
        fingerprint: "fp_loop",
      },
      clientRequestId: "r-loop",
      payloadHash: "h-loop",
      threadId: null,
      course: "discrete",
      docId: "01",
      questionText: "Объясни теорему 1",
      quote: null,
      nowMs: now,
    });
    if (adm.kind !== "admitted") {
      throw new Error("expected admitted");
    }

    expect(
      await db.first(
        db.prepare("SELECT model, reasoning_effort FROM usage_runs WHERE id = ?").bind(adm.runId),
      ),
    ).toEqual({ model: "gpt-6.1-terra", reasoning_effort: "high" });
    await db.run(
      db.prepare(
        "UPDATE service_config SET value_json = json_set(value_json, '$.buckets.low.effort', 'low') WHERE key = 'policy'",
      ),
    );

    await db.run(
      db
        .prepare(
          `INSERT INTO chat_messages (id, thread_id, seq, role, status, content_tex, course, doc_id, created_at, updated_at)
       VALUES ('earlier', ?, 0, 'user', 'done', 'Предыдущий вопрос', '', '', ?, ?)`,
        )
        .bind(adm.threadId, now - 3_600_000, now - 3_600_000),
    );

    let roundCalls = 0;
    const fakeProvider: LlmProvider = {
      async runRound(req) {
        await Promise.resolve();
        expect(
          req.input.some(
            (item) =>
              item.type === "message" &&
              item.role === "developer" &&
              item.content.some((c) => c.text.includes("/discrete/01")),
          ),
        ).toBe(true);
        expect(
          req.input.some(
            (item) =>
              item.type === "message" &&
              item.role === "user" &&
              item.content.some((c) => c.text.includes("Объясни теорему 1")),
          ),
        ).toBe(true);
        expect(req.model).toBe("gpt-6.1-terra");
        expect(req.effort).toBe("high");
        roundCalls += 1;
        if (roundCalls === 1) {
          return {
            completed: true,
            status: "completed",
            text: "",
            truncated: false,
            outputItems: [
              {
                type: "function_call",
                call_id: "topic",
                name: "set_topic",
                arguments: '{"title":"Разбор первой теоремы"}',
              },
            ],
            functionCalls: [
              {
                callId: "topic",
                name: "set_topic",
                arguments: '{"title":"Разбор первой теоремы"}',
              },
            ],
            usage: { inputTokens: 100, cachedTokens: 0, cacheWriteTokens: 0, outputTokens: 10 },
          };
        }
        if (roundCalls === 2) {
          return {
            completed: true,
            status: "completed",
            text: "",
            truncated: false,
            outputItems: [
              {
                type: "function_call",
                call_id: "c_1",
                name: "read_block",
                arguments: '{"id":"thm:1"}',
              },
            ],
            functionCalls: [{ callId: "c_1", name: "read_block", arguments: '{"id":"thm:1"}' }],
            usage: { inputTokens: 1000, cachedTokens: 0, cacheWriteTokens: 0, outputTokens: 100 },
          };
        }
        // Round 2 must receive matching function_call_output for c_1!
        const hasToolOutput = req.input.some(
          (item) => item.type === "function_call_output" && item.call_id === "c_1",
        );
        expect(hasToolOutput).toBe(true);
        req.onDelta("По [Теореме 1](#thm:1) всё следует сразу.");
        return {
          completed,
          status: completed ? "completed" : "incomplete",
          text: "По [Теореме 1](#thm:1) всё следует сразу.",
          truncated: false,
          outputItems: [
            {
              type: "message",
              role: "assistant",
              content: [{ type: "output_text", text: "По [Теореме 1](#thm:1) всё следует сразу." }],
            },
          ],
          functionCalls: [],
          usage: { inputTokens: 1500, cachedTokens: 800, cacheWriteTokens: 0, outputTokens: 150 },
        };
      },
    };

    const frames: ChatStreamFrame[] = [];
    await executeAgentRun({
      env,
      db,
      provider: fakeProvider,
      requestTitle: adm.requestTitle,
      questionCreatedAt: adm.questionCreatedAt,
      // Admitted at a fixed past time: the deadline counts from the real clock.
      generationDeadlineMs: Date.now() + policy.maxRunDurationMs,
      policy,
      runId: adm.runId,
      threadId: adm.threadId,
      course: "discrete",
      docId: "01",
      tier: "guest",
      bucket: adm.bucket,
      route: adm.route,
      initialReserveMicros: adm.reserveMicros,
      degraded: adm.degraded,
      questionText: "Объясни теорему 1",
      quote: null,
      signal: new AbortController().signal,
      isStoppedByUser: () => false,
      sendFrame: (f) => {
        frames.push(f);
      },
    });

    expect(frames.some((f) => f.type === "title" && f.title === "Разбор первой теоремы")).toBe(
      true,
    );
    expect(
      await db.first(
        db.prepare("SELECT generated_title FROM chat_threads WHERE id = ?").bind(adm.threadId),
      ),
    ).toEqual({ generated_title: "Разбор первой теоремы" });
    const reply = {
      messageId: adm.assistantMessageId,
      tex: "По Теореме 1 всё",
      label: "Ответ ассистента",
    };
    expect(await isValidAssistantQuote(db, adm.threadId, reply, "br_loop")).toBe(true);
    expect(await isValidAssistantQuote(db, adm.threadId, reply, "other")).toBe(false);
    expect(await isValidAssistantQuote(db, "other", reply, "br_loop")).toBe(false);
    expect(
      await isValidAssistantQuote(
        db,
        adm.threadId,
        { ...reply, tex: "выдуманная цитата" },
        "br_loop",
      ),
    ).toBe(false);
    expect(
      await isValidAssistantQuote(
        db,
        adm.threadId,
        { ...reply, messageId: adm.userMessageId },
        "br_loop",
      ),
    ).toBe(false);
    expect(roundCalls).toBe(3);
    expect(frames.some((f) => f.type === "step")).toBe(true);
    expect(
      frames.some((f) => f.type === "done" && f.status === (completed ? "done" : "incomplete")),
    ).toBe(true);

    const msg = await db.first<{ status: string; content_tex: string }>(
      db
        .prepare("SELECT status, content_tex FROM chat_messages WHERE id = ?")
        .bind(adm.assistantMessageId),
    );
    expect(msg).toEqual({
      status: completed ? "done" : "incomplete",
      content_tex: "По [Теореме 1](#thm:1) всё следует сразу.",
    });

    await db.run(
      db
        .prepare("UPDATE chat_messages SET content_tex = ? WHERE id = ?")
        .bind("_пример_ **кода**: `a * b * c`", adm.assistantMessageId),
    );
    expect(
      await isValidAssistantQuote(
        db,
        adm.threadId,
        { ...reply, tex: "пример кода: a * b * c" },
        "br_loop",
      ),
    ).toBe(true);

    await db.run(
      db
        .prepare("UPDATE chat_messages SET content_tex = ? WHERE id = ?")
        .bind("Формула \\(x+1\\) и код `\\(y\\)`", adm.assistantMessageId),
    );
    expect(
      await isValidAssistantQuote(db, adm.threadId, { ...reply, tex: "Формула $x+1$" }, "br_loop"),
    ).toBe(true);
    expect(
      await isValidAssistantQuote(db, adm.threadId, { ...reply, tex: "код $y$" }, "br_loop"),
    ).toBe(false);
    const snap = await readBudgetSnapshot(db, now);
    expect(snap.globalReserved).toBe(0);
    expect(snap.globalActual7d).toBeGreaterThan(0);
  },
);
