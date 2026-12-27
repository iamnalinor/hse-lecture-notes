import { expect, spyOn, test } from "bun:test";

import type { LlmRoundResult } from "../../../src/types";

import { applyInterruption } from "../../../src/chat/agent/settle";
import { type AgentLoopParams, createTurnState } from "../../../src/chat/agent/state";
import { TrackedD1 } from "../../../src/db";
import { fixture } from "../../support/agent-loop";

const ANSWER: LlmRoundResult = {
  completed: true,
  status: "completed",
  text: "Ответ",
  truncated: false,
  outputItems: [
    { type: "message", role: "assistant", content: [{ type: "output_text", text: "Ответ" }] },
  ],
  functionCalls: [],
  usage: { inputTokens: 10_000, cachedTokens: 0, cacheWriteTokens: 0, outputTokens: 500 },
};

test("an interruption drops the upstream status recorded before it", () => {
  const p = {
    initialReserveMicros: 0,
    generatedTitle: "Тема",
    isStoppedByUser: () => false,
    signal: new AbortController().signal,
  } as unknown as AgentLoopParams;
  const s = createTurnState(p);
  s.errorCode = "upstream_rate_limited";
  s.errorDetail = "HTTP 429";
  applyInterruption(p, s, { timedOut: true });
  expect(s).toMatchObject({ errorCode: "run_timeout", errorDetail: null });
});

test.each(["before", "after"])(
  "an answer is saved and charged once when the storage fails %s the write",
  async (moment) => {
    // eslint-disable-next-line @typescript-eslint/unbound-method -- called with the spy's `this` below
    const { batch } = TrackedD1.prototype;
    let failures = 0;
    const failing = spyOn(TrackedD1.prototype, "batch").mockImplementation(async function (
      this: TrackedD1,
      statements: D1PreparedStatement[],
    ) {
      const isFinal = hasAnswered && failures === 0;
      if (!isFinal) {
        return await batch.call(this, statements);
      }
      failures++;
      if (moment === "after") {
        await batch.call(this, statements);
      }
      throw new Error("D1_ERROR: network connection lost");
    } as typeof batch);
    let hasAnswered = false;
    try {
      const r = await fixture([], 6, true, undefined, undefined, {
        provider: {
          async runRound(req) {
            await Promise.resolve();
            req.onDelta("Ответ");
            hasAnswered = true;
            return ANSWER;
          },
        },
      });
      expect(failures).toBe(1);
      expect(r.message).toMatchObject({ status: "done", content_tex: "Ответ" });
      expect(r.frames.at(-1)).toMatchObject({ type: "done", status: "done", text: "Ответ" });
      const budget = r.shim.sqlite
        .query("SELECT global_reserved_micros FROM budget_reserves")
        .get();
      expect(budget).toEqual({ global_reserved_micros: 0 });
      const cost = r.shim.sqlite.query("SELECT actual_cost_micros FROM usage_runs").values();
      const charged = r.shim.sqlite
        .query("SELECT SUM(global_actual_micros) FROM budget_hourly")
        .values();
      expect(charged).toEqual(cost);
    } finally {
      failing.mockRestore();
    }
  },
);
