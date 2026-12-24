import { expect, test } from "bun:test";

import { applyInterruption } from "../../../src/chat/agent/settle";
import { type AgentLoopParams, createTurnState } from "../../../src/chat/agent/state";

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
  applyInterruption(p, s, { timedOut: true, runAborted: false });
  expect(s).toMatchObject({ errorCode: "run_timeout", errorDetail: null });
});
