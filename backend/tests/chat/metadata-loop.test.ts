import { expect, spyOn, test } from "bun:test";

import type {
  ChatStreamFrame,
  Env,
  LlmInputItem,
  LlmProvider,
  LlmRoundRequest,
  LlmRoundResult,
  ServicePolicy,
} from "../../src/types";

import defaults from "../../policy.json";
import { executeAgentRun } from "../../src/chat/agent-loop";
import { turnTools } from "../../src/chat/agent/tool-calls";
import { SYSTEM_PROMPT } from "../../src/chat/system-prompt";
import { AgentToolRunner } from "../../src/chat/tools/runner";
import { sha256Hex } from "../../src/crypto";
import { TrackedD1 } from "../../src/db";
import { defined } from "../../src/defined";
import { AnthropicMessagesProvider } from "../../src/llm/anthropic-provider";
import { OpenAIResponsesProvider } from "../../src/llm/openai-provider";
import { admitRunAtomic } from "../../src/quotas/admit";
import { isNonEmpty } from "../../src/text";
import { block, sse, start, stop, text, toolUse } from "../support/anthropic";
import { answering } from "../support/async";
import { SqliteD1Shim } from "../support/d1";

const topic = (title = "Тема") => ({
  callId: `t${crypto.randomUUID()}`,
  name: "set_topic",
  arguments: JSON.stringify({ title }),
});
const suggest = (suggestion = "Объясни подробнее") => ({
  callId: `s${crypto.randomUUID()}`,
  name: "suggest_reply",
  arguments: JSON.stringify({ suggestion }),
});
const round = (
  text: string,
  calls: LlmRoundResult["functionCalls"] = [],
  isCompleted = true,
): LlmRoundResult => ({
  completed: isCompleted,
  status: isCompleted ? "completed" : "incomplete",
  text,
  truncated: false,
  outputItems: [
    ...(text === ""
      ? []
      : [
          {
            type: "message",
            role: "assistant",
            content: [{ type: "output_text", text }],
          } as LlmInputItem,
        ]),
    ...calls.map(
      (c): LlmInputItem => ({
        type: "function_call",
        call_id: c.callId,
        name: c.name,
        arguments: c.arguments,
      }),
    ),
  ],
  functionCalls: calls,
  usage: { inputTokens: 10, cachedTokens: 0, cacheWriteTokens: 0, outputTokens: 5 },
});
async function fixture(
  rounds: LlmRoundResult[],
  maxRounds = 6,
  hasTitle = false,
  maxOutputChars = defaults.maxToolOutputChars,
  maxRunDurationMs = defaults.maxRunDurationMs,
  options: {
    stop?: AbortController;
    routes?: NonNullable<ServicePolicy["routes"]>;
    question?: string;
    generationDeadlineMs?: number;
    provider?: LlmProvider;
    env?: Partial<Env>;
    /** Asks the question in the thread of an earlier fixture. */
    after?: { shim: SqliteD1Shim; threadId: string };
  } = {},
) {
  const shim = options.after?.shim ?? new SqliteD1Shim(),
    db = new TrackedD1(shim.asD1()),
    policy = {
      ...structuredClone(defaults),
      maxToolRounds: maxRounds,
      maxRunDurationMs,
      maxToolOutputChars: maxOutputChars,
      maxTotalToolOutputChars: maxOutputChars,
      routes: options.routes,
    };
  const env = { DB: shim.asD1(), LLM_PROVIDER: "openai", ...options.env } as Env;
  const admit = await admitRunAtomic(db, policy, {
    env,
    axes: { tier: "guest", telegramId: null, browserId: "b", ipAddress: "i", fingerprint: "" },
    clientRequestId: crypto.randomUUID(),
    payloadHash: "h",
    threadId: options.after?.threadId ?? null,
    course: "",
    docId: "",
    questionText: options.question ?? "Вопрос",
    quote: null,
  });
  if (admit.kind !== "admitted") {
    throw new Error(admit.kind);
  }
  if (hasTitle) {
    shim.sqlite.query("UPDATE chat_threads SET generated_title='Existing'").run();
  }
  const frames: ChatStreamFrame[] = [],
    requests: LlmRoundRequest[] = [];
  await executeAgentRun({
    env,
    db,
    provider: options.provider ?? {
      async runRound(req) {
        await Promise.resolve();
        requests.push(req);
        const r = rounds.shift();
        if (r === undefined) {
          throw new Error("unexpected extra request");
        }
        if (isNonEmpty(r.text)) {
          req.onDelta(r.text);
        }
        return r;
      },
    },
    policy,
    generationDeadlineMs: options.generationDeadlineMs ?? admit.generationDeadlineMs,
    runId: admit.runId,
    threadId: admit.threadId,
    preparedContext: admit.preparedContext,
    generatedTitle: hasTitle ? "Existing" : admit.generatedTitle,
    contextLimited: admit.contextLimited,
    course: "",
    docId: "",
    tier: "guest",
    bucket: admit.bucket,
    route: admit.route,
    initialReserveMicros: admit.reserveMicros,
    degraded: admit.degraded,
    questionCreatedAt: admit.questionCreatedAt,
    questionText: options.question ?? "Вопрос",
    quote: null,
    signal: options.stop?.signal ?? new AbortController().signal,
    isStoppedByUser: () => Boolean(options.stop?.signal.aborted),
    sendFrame: (f) => {
      frames.push(f);
    },
  });
  const message = shim.sqlite
    .query(
      "SELECT status,content_tex,suggestion FROM chat_messages WHERE role='assistant' ORDER BY seq DESC",
    )
    .get();
  return { shim, threadId: admit.threadId, frames, requests, message };
}

test("a run that starts after its generation deadline never calls the model", async () => {
  const { requests, shim } = await fixture([], 6, false, undefined, undefined, {
    generationDeadlineMs: Date.now() - 1,
  });
  expect(requests).toHaveLength(0);
  expect(shim.sqlite.query("SELECT status, error_code FROM usage_runs").get()).toEqual({
    status: "incomplete",
    error_code: "run_timeout",
  });
});

const readAs = (callId: string) => ({
  callId,
  name: "read_document",
  arguments: '{"course":"algebra"}',
});
const read = () => ({
  callId: `read${crypto.randomUUID()}`,
  name: "read_document",
  arguments: JSON.stringify({ course: "algebra" }),
});
test("the topic comes with the first round's other calls, with no round of its own", async () => {
  const r = await fixture([round("", [topic(), read()]), round("Ответ")]);
  expect(r.requests).toHaveLength(2);
  expect(r.requests[0]?.toolChoice).toBe("auto");
  expect(r.requests[0]?.tools.map(({ name }) => name)).toEqual(turnTools().map(({ name }) => name));
  expect(r.message).toMatchObject({ status: "done", content_tex: "Ответ" });
  expect(r.frames.findIndex((f) => f.type === "title")).toBeLessThan(
    r.frames.findIndex((f) => f.type === "delta"),
  );
  expect(JSON.stringify(r.frames)).not.toContain("set_topic");
});
test("a topic beside the answer text is saved in one round", async () => {
  const r = await fixture([round("Ответ", [topic("Ранг матрицы")])]);
  expect(r.requests).toHaveLength(1);
  expect(r.message).toMatchObject({ status: "done", content_tex: "Ответ" });
  expect(r.frames.some((f) => f.type === "title" && f.title === "Ранг матрицы")).toBe(true);
});
test("a first answer without a topic is published; the thread keeps no generated title", async () => {
  const r = await fixture([round("Ответ")]);
  expect(r.message).toMatchObject({ status: "done", content_tex: "Ответ" });
  expect(r.frames.some((f) => f.type === "title")).toBe(false);
  expect(r.shim.sqlite.query("SELECT generated_title FROM chat_threads").get()).toEqual({
    generated_title: null,
  });
});
test("answer without a suggestion is complete without a repair", async () => {
  const r = await fixture([round("Ответ")], 6, true);
  expect(r.requests).toHaveLength(1);
  expect(r.message).toMatchObject({ status: "done", suggestion: null });
});
test("optional suggestion follows the answer and bad suggestion never rejects it", async () => {
  for (const value of ["Объясни дальше", "**Wrong**"]) {
    const r = await fixture([round("Ответ", [suggest(value)])], 6, true);
    expect(r.requests).toHaveLength(1);
    expect(r.message).toMatchObject({
      status: "done",
      suggestion: value.includes("**") ? null : value,
    });
    expect(JSON.stringify(r.frames)).not.toContain("suggest_reply");
  }
});
test("topic change is immediate even when a later round is incomplete", async () => {
  const r = await fixture([round("", [topic("Новая тема")]), round("Часть", [], false)], 6, true);
  expect(r.frames.some((f) => f.type === "title" && f.title === "Новая тема")).toBe(true);
  expect(r.shim.sqlite.query("SELECT generated_title FROM chat_threads").get()).toEqual({
    generated_title: "Новая тема",
  });
  expect(r.message).toMatchObject({ status: "incomplete", suggestion: null });
});
test("parallel reads stay enabled and executed calls never exceed sixteen", async () => {
  const reads = Array.from({ length: 18 }, (_, n) => ({
    callId: `r${n}`,
    name: "read_document",
    arguments: '{"course":"math"}',
  }));
  const r = await fixture([round("", reads), round("Ответ")], 6, true);
  expect(r.message).toMatchObject({ status: "done" });
  expect(r.requests.at(-1)?.toolChoice).toBe("none");
  expect(r.shim.sqlite.query("SELECT tool_calls FROM usage_runs").get()).toEqual({
    tool_calls: 16,
  });
});

test("missing usage is estimated separately for every round", async () => {
  const a = round("", [topic()]),
    b = round("Ответ");
  a.usage = null;
  b.usage = null;
  const r = await fixture([a, b]);
  const run = r.shim.sqlite
    .query("SELECT actual_cost_micros,is_cost_uncertain FROM usage_runs")
    .get() as { actual_cost_micros: number; is_cost_uncertain: number };
  expect(run.actual_cost_micros).toBeGreaterThanOrEqual(2000);
  expect(run.is_cost_uncertain).toBe(1);
});
test("a final plain answer succeeds when no further tools are allowed", async () => {
  const r = await fixture([round("Ответ")], 1, true);
  expect(r.requests[0]?.toolChoice).toBe("none");
  expect(r.message).toMatchObject({ status: "done" });
});
test("unknown calls are hidden, not executed, and keep the answer incomplete", async () => {
  const r = await fixture(
    [round("Ответ", [{ callId: "bad", name: "unknown_tool", arguments: "{}" }])],
    6,
    true,
  );
  expect(r.message).toMatchObject({ status: "incomplete" });
  expect(r.frames.some((f) => f.type === "step")).toBe(false);
});

test("truncated and exhausted tool outputs remain text and do not crash the run", async () => {
  const r = await fixture(
    [round("", [readAs("r1"), readAs("r2")]), round("Ответ по материалам")],
    6,
    true,
    20,
  );
  expect(r.message).toMatchObject({ status: "done" });
  const outputs = defined(r.requests[1]).input.filter((i) => i.type === "function_call_output");
  expect(outputs).toHaveLength(2);
  expect(defined(outputs[0]).output).toContain("truncated");
  expect(defined(outputs[1]).output).toContain("tool_output_limit");
});

test("oversized optional suggestion is discarded while preserving a complete answer", async () => {
  const oversized = suggest("x".repeat(5000));
  const r = await fixture([round("Ответ", [oversized])], 6, true);
  expect(r.message).toMatchObject({ status: "done", suggestion: null, content_tex: "Ответ" });
  expect(r.requests).toHaveLength(1);
});

test("exhausted material output forces the next answer and stays out of public steps", async () => {
  const r = await fixture(
    [round("", [readAs("b1"), readAs("b2")]), round("Ответ по найденному")],
    8,
    true,
    20,
  );
  expect(r.requests[1]?.toolChoice).toBe("none");
  expect(r.message).toMatchObject({ status: "done", content_tex: "Ответ по найденному" });
  const outputs = defined(r.requests[1]).input.filter((i) => i.type === "function_call_output");
  expect(defined(outputs[1]).output).toContain("tool_output_limit");
  expect(JSON.stringify(r.frames)).not.toContain("Лимит инструментов");
  const stored = r.shim.sqlite
    .query("SELECT steps_json FROM chat_messages WHERE role='assistant'")
    .get() as { steps_json: string };
  expect(stored.steps_json).not.toContain("Лимит инструментов");
});

const lastOutputs = (r: Fixture, n: number) =>
  defined(r.requests[n])
    .input.filter((i) => i.type === "function_call_output")
    .map((i) => i.output);

test("a suggestion from a research round is kept when the answer brings none", async () => {
  const suggestion = "Помоги составить план подготовки";
  const r = await fixture([round("", [read(), suggest(suggestion)]), round("Ответ")], 6, true);
  expect(r.message).toMatchObject({ status: "done", content_tex: "Ответ", suggestion });
  expect(r.frames.at(-1)).toMatchObject({ type: "done", text: "Ответ", suggestion });
  expect(lastOutputs(r, 1).join(",")).toContain('"ok":true');
});

test("the last valid suggestion of the turn wins", async () => {
  const suggestion = "А как это доказать?";
  const r = await fixture(
    [round("", [read(), suggest("Ранняя подсказка")]), round("Ответ", [suggest(suggestion)])],
    6,
    true,
  );
  expect(r.message).toMatchObject({ status: "done", content_tex: "Ответ", suggestion });
  expect(r.frames.at(-1)).toMatchObject({ type: "done", suggestion });
});

test("the last of two suggestions in one response wins", async () => {
  const r = await fixture([round("Ответ", [suggest("Первая"), suggest("Вторая")])], 6, true);
  expect(r.message).toMatchObject({ status: "done", suggestion: "Вторая" });
});

test("a student who writes in lowercase gets a suggestion in lowercase", async () => {
  const r = await fixture(
    [round("Ответ", [suggest("А как найти аргумент?")])],
    6,
    true,
    undefined,
    undefined,
    {
      question: "х и у это что?",
    },
  );
  expect(r.message).toMatchObject({ status: "done", suggestion: "а как найти аргумент?" });
});

test("an invalid later suggestion does not erase an earlier valid one", async () => {
  const r = await fixture(
    [round("", [read(), suggest("Объясни дальше")]), round("Ответ", [suggest("**Bad**")])],
    6,
    true,
  );
  expect(r.message).toMatchObject({ status: "done", suggestion: "Объясни дальше" });
});

test("a suggestion survives the forced last round that cannot call tools", async () => {
  const r = await fixture([round("", [read(), suggest("Дальше")]), round("Ответ")], 2, true);
  expect(r.requests[1]?.toolChoice).toBe("none");
  expect(r.message).toMatchObject({ status: "done", content_tex: "Ответ", suggestion: "Дальше" });
});

test("suggestion before text within the same response is accepted", async () => {
  const result = round("Ответ", [suggest()]);
  result.outputItems.reverse();
  const r = await fixture([result], 6, true);
  expect(r.message).toMatchObject({ status: "done", suggestion: "Объясни подробнее" });
  expect(r.requests).toHaveLength(1);
});

test("an early suggestion never leaks into an incomplete turn", async () => {
  for (const result of [round("", []), round("Часть", [], false)]) {
    const r = await fixture([round("", [read(), suggest()]), result], 6, true);
    expect(r.message).toMatchObject({ status: "incomplete", suggestion: null });
    expect(r.frames.at(-1)).toMatchObject({ type: "done", suggestion: null });
  }
});

test("a hung tool settles once at the deadline or on explicit stop and ignores late results", async () => {
  for (const isManual of [false, true]) {
    const stop = new AbortController();
    const late = Promise.withResolvers<Awaited<ReturnType<AgentToolRunner["execute"]>>>();
    const tool = spyOn(AgentToolRunner.prototype, "execute").mockImplementation(async () => {
      if (isManual) {
        stop.abort("user_stop");
      }
      return await late.promise;
    });
    try {
      const state = await fixture(
        [round("Часть ответа", [{ name: "search_materials", callId: "find", arguments: "{}" }])],
        6,
        true,
        1000,
        40,
        { stop },
      );
      expect(state.message).toMatchObject({
        status: isManual ? "stopped" : "incomplete",
        content_tex: "Часть ответа",
      });
      const done = state.frames.filter((f) => f.type === "done");
      expect(done).toHaveLength(1);
      expect(done[0]?.steps[0]?.state).toBe("error");
      expect(
        state.shim.sqlite.query("SELECT global_reserved_micros FROM budget_reserves").get(),
      ).toEqual({ global_reserved_micros: 0 });
      const count = state.frames.length;
      late.resolve({ fromCache: false, output: "late", step: { kind: "search", state: "done" } });
      await Promise.resolve();
      expect(state.frames).toHaveLength(count);
    } finally {
      tool.mockRestore();
    }
  }
});

type Fixture = Awaited<ReturnType<typeof fixture>>;
const storedReplay = (r: Fixture) =>
  r.shim.sqlite
    .query("SELECT agent_items_json AS json FROM chat_messages WHERE role='assistant'")
    .get() as { json: null | string };
const finalizedRun = (r: Fixture) =>
  r.shim.sqlite.query("SELECT status, reserved_cost_micros FROM usage_runs").get();

test("a normal answer keeps the continuation context", async () => {
  const r = await fixture([round("Ответ")], 6, true);
  const replay = defined(storedReplay(r).json);
  expect(JSON.parse(replay)).toMatchObject({ complete: true });
  expect(finalizedRun(r)).toEqual({ status: "done", reserved_cost_micros: 0 });
});

test.each([
  // eslint-disable-next-line unicorn/text-encoding-identifier-case -- a label of the test case, not an encoding name
  ["ASCII", "a", 1_000_001],
  // 600k characters stay below the cap as a string length but are 1.2 MB as UTF-8.
  ["Cyrillic", "ж", 600_000],
])(
  "an oversized %s continuation is dropped while the answer is saved",
  async (_name, char, count) => {
    const text = char.repeat(count);
    const r = await fixture([round(text)], 6, true);
    expect(storedReplay(r).json).toBeNull();
    expect(r.message).toMatchObject({ status: "done", content_tex: text });
    expect(finalizedRun(r)).toEqual({ status: "done", reserved_cost_micros: 0 });
  },
);

const signedThinking = (index: number) =>
  block(
    index,
    { type: "thinking", thinking: "", signature: "" },
    { type: "signature_delta", signature: `sig${index}` },
  );

/** A short visible note, hidden progress and the suggestion: the API waits for the tool result. */
const NOTE_AND_SUGGESTION = [
  start(),
  ...signedThinking(0),
  ...text(1, "Разберем по шагам."),
  ...signedThinking(2),
  ...toolUse(3, { id: "toolu_1", name: "suggest_reply" }, '{"suggestion":"А дальше?"}'),
  ...stop("tool_use"),
];

/** Prices of a Claude route, all different so that a swapped rate changes the sum. */
const CLAUDE_PRICING = {
  inputMicrosPer1M: 3_000_000,
  cachedInputMicrosPer1M: 300_000,
  cacheWriteMicrosPer1M: 3_750_000,
  outputMicrosPer1M: 15_000_000,
  minUncertainRoundMicros: 1000,
};
const CLAUDE_ROUTES = Object.fromEntries(
  ["high", "low"].map((bucket) => [
    bucket,
    {
      guest: {
        model: "claude-sonnet-5-6",
        effort: "medium",
        pricingVersion: 1,
        pricing: CLAUDE_PRICING,
      },
    },
  ]),
);

const usageOf = (shim: SqliteD1Shim) =>
  shim.sqlite
    .query(
      "SELECT status, error_code, input_tokens, output_tokens, actual_cost_micros FROM usage_runs ORDER BY rowid DESC",
    )
    .get() as Record<string, number | string>;

/** The loop with the real Anthropic parser; each response of the API is a list of events. */
async function anthropicFixture(
  responses: ReturnType<typeof start>[][],
  options: Pick<NonNullable<Parameters<typeof fixture>[5]>, "after" | "routes"> = {},
) {
  const bodies: string[] = [];
  const provider = new AnthropicMessagesProvider(
    { ANTHROPIC_API_KEY: "fake-key" },
    {
      fetchImpl: answering((_url, init) => {
        bodies.push(init?.body as string);
        return new Response(sse(responses.shift() ?? []));
      }),
    },
  );
  const run = await fixture([], 6, true, undefined, undefined, {
    provider,
    env: { LLM_PROVIDER: "anthropic", ANTHROPIC_API_KEY: "fake-key" },
    routes: CLAUDE_ROUTES,
    ...options,
  });
  return { ...run, bodies, usage: usageOf(run.shim) };
}

/** The same loop with the real OpenAI parser; each response is one terminal event. */
async function openAiFixture(outputs: unknown[][]) {
  const bodies: string[] = [];
  const provider = new OpenAIResponsesProvider(
    { OPENAI_API_KEY: "fake-key" },
    {
      fetchImpl: answering((_url, init) => {
        bodies.push(init?.body as string);
        const output = outputs.shift() ?? [];
        const usage = { input_tokens: 10, output_tokens: 7 };
        const event = {
          type: "response.completed",
          response: { status: "completed", output, usage },
        };
        return new Response(`data: ${JSON.stringify(event)}\n\n`);
      }),
    },
  );
  const run = await fixture([], 6, true, undefined, undefined, { provider });
  return { ...run, bodies, usage: usageOf(run.shim) };
}

test("a note before suggest_reply is not the answer: Claude is asked for the rest", async () => {
  const cached = {
    input_tokens: 10,
    cache_read_input_tokens: 2000,
    cache_creation_input_tokens: 400,
    output_tokens: 1,
  };
  const r = await anthropicFixture([
    NOTE_AND_SUGGESTION,
    [start(cached), ...text(0, "Ответ: 4."), ...stop("end_turn")],
  ]);
  expect(r.bodies).toHaveLength(2);
  expect(r.bodies[1]).toContain('"signature":"sig2"');
  expect(r.bodies[1]).toContain('"tool_use_id":"toolu_1"');
  expect(r.message).toMatchObject({
    status: "done",
    content_tex: "Разберем по шагам.\n\nОтвет: 4.",
    suggestion: "А дальше?",
  });
  // Round 1: 10 input and 7 output. Round 2: 10 plain, 2000 read, 400 written and 7 output.
  // 20 * 3 + 2000 * 0.3 + 400 * 3.75 + 14 * 15 = 2370 micros.
  expect(r.usage).toMatchObject({
    input_tokens: 2420,
    output_tokens: 14,
    actual_cost_micros: 2370,
  });
});

test("an empty closing response of Claude leaves the note as an unfinished answer", async () => {
  const r = await anthropicFixture([NOTE_AND_SUGGESTION, [start(), ...stop("end_turn")]]);
  expect(r.message).toMatchObject({ status: "incomplete", content_tex: "Разберем по шагам." });
  // 20 input and 14 output tokens: both rounds are billed.
  expect(r.usage).toMatchObject({
    status: "incomplete",
    error_code: "upstream_empty_answer",
    actual_cost_micros: 270,
  });
});

test("an empty continuation of OpenAI leaves the text before it as an unfinished answer", async () => {
  const note = {
    type: "message",
    role: "assistant",
    content: [{ type: "output_text", text: "Посмотрю конспект." }],
  };
  const read = {
    type: "function_call",
    call_id: "call_1",
    name: "read_document",
    arguments: "{}",
  };
  const r = await openAiFixture([[note, read], []]);
  expect(r.bodies).toHaveLength(2);
  expect(r.message).toMatchObject({ status: "incomplete", content_tex: "Посмотрю конспект." });
  // Each round: 10 input at 0.1 and 7 output at 0.5 micros per token, rounded up to 5.
  expect(r.usage).toMatchObject({
    status: "incomplete",
    error_code: "upstream_empty_answer",
    actual_cost_micros: 10,
  });
});

const messagesOf = (body: string | undefined) =>
  (JSON.parse(defined(body)) as { messages: { role: string; content: unknown[] }[] }).messages;
const ANSWER = [start(), ...signedThinking(0), ...text(1, "Ответ: 4."), ...stop("end_turn")];

test("the next question to Claude repeats the stored turn exactly, thinking included", async () => {
  const first = await anthropicFixture([
    [
      start(),
      ...signedThinking(0),
      ...block(1, { type: "redacted_thinking", data: "hidden" }),
      ...toolUse(2, { id: "toolu_1", name: "read_document" }, '{"course":"algebra"}'),
      ...toolUse(3, { id: "toolu_2", name: "read_document" }, '{"course":"calculus"}'),
      ...stop("tool_use"),
    ],
    ANSWER,
  ]);
  const second = await anthropicFixture([ANSWER], { after: first });
  const cached = messagesOf(first.bodies[1]);
  const sent = messagesOf(second.bodies[0]);
  expect(sent.slice(0, cached.length)).toEqual(cached);
  expect(JSON.stringify(cached)).toContain('"data":"hidden"');
  expect(sent[cached.length]).toEqual({
    role: "assistant",
    content: [
      { type: "thinking", thinking: "", signature: "sig0" },
      { type: "text", text: "Ответ: 4." },
    ],
  });

  // Another model cannot read the thinking: it gets the visible text of both answers.
  const routes = structuredClone(CLAUDE_ROUTES);
  for (const { guest } of Object.values(routes)) {
    guest.model = "claude-opus-5-6";
  }
  const third = await anthropicFixture([ANSWER], { after: first, routes });
  expect(third.bodies[0]).not.toContain("signature");
  expect(third.bodies[0]).not.toContain("tool_use");
  expect(messagesOf(third.bodies[0]).filter(({ role }) => role === "assistant")).toEqual(
    Array.from({ length: 2 }, () => ({
      role: "assistant",
      content: [{ type: "text", text: "Ответ: 4." }],
    })),
  );
});

test("a refused question stays visible but out of the context of the next one", async () => {
  const refused = await anthropicFixture([
    [start(), ...text(0, "Начало отказа"), ...stop("refusal")],
  ]);
  expect(refused.usage).toMatchObject({ status: "incomplete", error_code: "upstream_refusal" });
  expect(refused.message).toMatchObject({ status: "incomplete", content_tex: "Начало отказа" });
  const next = await anthropicFixture([ANSWER], { after: refused });
  expect(next.message).toMatchObject({ status: "done" });
  expect(messagesOf(next.bodies[0]).map(({ role }) => role)).toEqual(["user"]);
  expect(next.bodies[0]).not.toContain("Начало отказа");
});

test("the paragraph break between rounds counts against the response limit", async () => {
  const r = await fixture([round("Раз", [read()]), round("Два")]);
  const [first, second] = r.requests.map(({ maxResponseChars }) => maxResponseChars);
  expect(defined(first) - defined(second)).toBe("Раз\n\n".length);
});

/**
The text OpenAI caches: a change drops the cached prefix of every thread, so update these hashes
only together with a deliberate change of the prompt or of the metadata tools.
*/
const OPENAI_METADATA_PROMPT_SHA =
  "ed2070bce701eea77861242d982905b83d6753d3e9ea1bb70142c2b50e507723";
const OPENAI_METADATA_TOOLS_SHA =
  "a4616efd8e51773a0ba60776071e39596e19ee476803904f5b8fbfb455ea5ff4";
type SentTool = { name: string; description: string };
const isMetadata = ({ name }: SentTool) => name === "set_topic" || name === "suggest_reply";

test("OpenAI gets the cached prompt and tools, Claude is told to call before the answer", async () => {
  const answer = {
    type: "message",
    role: "assistant",
    content: [{ type: "output_text", text: "Ответ" }],
  };
  const openAi = await openAiFixture([[answer]]);
  const sent = JSON.parse(defined(openAi.bodies[0])) as {
    instructions: string;
    tools: SentTool[];
  };
  expect(sent.instructions.startsWith(`${SYSTEM_PROMPT}\n\n`)).toBe(true);
  expect(await sha256Hex(sent.instructions.slice(SYSTEM_PROMPT.length + 2))).toBe(
    OPENAI_METADATA_PROMPT_SHA,
  );
  const metadataTools = JSON.stringify(sent.tools.filter((tool) => isMetadata(tool)));
  expect(await sha256Hex(metadataTools)).toBe(OPENAI_METADATA_TOOLS_SHA);

  const claude = await anthropicFixture([[start(), ...text(0, "Ответ"), ...stop("end_turn")]]);
  const body = defined(claude.bodies[0]);
  expect(body).toContain("до текста ответа");
  expect(body).toContain("перед текстом ответа");
  for (const beside of ["рядом с текстом ответа", "вместе с финальным", "в любом раунде"]) {
    expect(body).not.toContain(beside);
  }
});
