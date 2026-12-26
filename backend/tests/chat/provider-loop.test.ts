import { expect, test } from "bun:test";

import type { SqliteD1Shim } from "../support/d1";

import { SYSTEM_PROMPT } from "../../src/chat/system-prompt";
import { sha256Hex } from "../../src/crypto";
import { defined } from "../../src/defined";
import { AnthropicMessagesProvider } from "../../src/llm/anthropic-provider";
import { OpenAIResponsesProvider } from "../../src/llm/openai-provider";
import { fixture } from "../support/agent-loop";
import { block, sse, start, stop, text, toolUse } from "../support/anthropic";
import { answering } from "../support/async";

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
