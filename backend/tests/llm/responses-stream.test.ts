import { expect, test } from "bun:test";

import { ResponseEofError } from "../../src/llm/errors";
import { parseResponsesSseStream } from "../../src/llm/responses-stream";
import { rejection } from "../support/async";

const msg = (text: string) => ({
  type: "message",
  role: "assistant",
  content: [{ type: "output_text", text }],
});
const topic = {
  type: "function_call",
  call_id: "topic1",
  name: "set_topic",
  arguments: '{"title":"Тема"}',
};
async function run(output: unknown[], extra: unknown[] = [], status = "completed") {
  const events = [
    {
      type: "response.output_item.added",
      output_index: 0,
      item: { type: "message", role: "assistant", id: "m" },
    },
    { type: "response.output_text.delta", output_index: 0, item_id: "m", delta: "Ответ" },
    ...extra,
    {
      type: `response.${status}`,
      response: {
        id: "r",
        status,
        output,
        usage: { input_tokens: 10, output_tokens: 3, input_tokens_details: { cached_tokens: 4 } },
      },
    },
  ];
  const bytes = new TextEncoder().encode(
    events.map((e) => `data: ${JSON.stringify(e)}\n\n`).join(""),
  );
  const seen: string[] = [];
  const result = await parseResponsesSseStream(
    new ReadableStream({
      start(c) {
        for (let i = 0; i < bytes.length; i += 7) {
          c.enqueue(bytes.slice(i, i + 7));
        }
        c.close();
      },
    }),
    24_000,
    (d) => {
      seen.push(d);
    },
    undefined,
    { enforceProtocol: true },
  );
  return { result, seen: seen.join("") };
}
test("only the first text message is the answer: later messages are cut from streaming and final text", async () => {
  const { result, seen } = await run(
    [msg("Ответ"), msg("Исправляю"), topic],
    [
      {
        type: "response.output_item.added",
        output_index: 1,
        item: { type: "message", role: "assistant", id: "m2" },
      },
      { type: "response.output_text.delta", output_index: 1, item_id: "m2", delta: "Исправляю" },
    ],
  );
  expect(seen).toBe("Ответ");
  expect(result.text).toBe("Ответ");
  expect(JSON.stringify(result.outputItems)).not.toContain("Исправляю");
  expect(result.protocolViolations).toEqual([]);
});
test("a final text longer than the stream is sent to its end, a different one is a violation", async () => {
  const longer = await run([msg("Ответ целиком")]);
  expect(longer.seen).toBe("Ответ целиком");
  expect(longer.result.text).toBe("Ответ целиком");
  expect(longer.result.protocolViolations).toEqual([]);
  const other = await run([msg("Другое")]);
  expect(other.seen).toBe("Ответ");
  expect(other.result.protocolViolations).toEqual(["text_mismatch"]);
});
test("text and metadata preserve order and usage", async () => {
  const { result } = await run([msg("Ответ"), topic]);
  expect(result.usage?.cachedTokens).toBe(4);
  expect(result.completed).toBe(true);
});
test("incomplete keeps usage and never reports completed", async () => {
  const { result } = await run([msg("Ответ")], [], "incomplete");
  expect(result.completed).toBe(false);
  expect(result.usage?.inputTokens).toBe(10);
});
for (const invalid of [
  { type: "function_call", name: "set_topic", arguments: "{}" },
  { ...topic, call_id: 42 },
  { type: "message", role: "assistant", content: [{ type: "unknown", text: "secret" }] },
  { type: "future_tool", text: "secret" },
]) {
  test("unexpected output is a protocol violation", async () => {
    expect((await run([invalid])).result.protocolViolations?.length).toBeGreaterThan(0);
  });
}

test("text over the response limit is cut and leaves the round incomplete", async () => {
  const { result, seen } = await run(
    [msg("x".repeat(24_001)), topic],
    [{ type: "response.output_text.delta", output_index: 0, delta: "x".repeat(24_001) }],
  );
  expect(seen).toHaveLength(24_000);
  expect(result.text).toBe(seen);
  expect(result.truncated).toBe(true);
  expect(result.completed).toBe(false);
  expect(result.observedOutputChars).toBe(24_000);
});

test("oversized optional suggestion does not invalidate the answer, streamed or terminal", async () => {
  const call = {
    ...topic,
    name: "suggest_reply",
    arguments: JSON.stringify({ suggestion: "x".repeat(5000) }),
  };
  for (const extra of [
    [],
    [
      { type: "response.output_item.added", output_index: 1, item: call },
      { type: "response.function_call_arguments.delta", output_index: 1, delta: call.arguments },
    ],
  ]) {
    const { result, seen } = await run([msg("Ответ"), call], extra);
    expect(result.completed).toBe(true);
    expect(result.truncated).toBe(false);
    expect(result.protocolViolations).toEqual([]);
    expect(seen).toBe("Ответ");
  }
});

const streamOf = (raw: string): ReadableStream<Uint8Array> =>
  new ReadableStream({
    start(c) {
      c.enqueue(new TextEncoder().encode(raw));
      c.close();
    },
  });
const ignore = () => {
  // The answer text is not under test.
};

test("an event name cut off without a newline does not count as a started response", async () => {
  const cut = parseResponsesSseStream(streamOf("event: response.created"), 100, ignore);
  expect(await rejection(cut)).toBeInstanceOf(ResponseEofError);
  const whole = await parseResponsesSseStream(streamOf("event: response.created\n"), 100, ignore);
  expect(whole.completed).toBe(false);
});

test("a final text that ends exactly at the limit is sent to its end", async () => {
  const streamed = "а".repeat(40);
  const final = streamed + "б".repeat(20);
  const events = [
    {
      type: "response.output_item.added",
      output_index: 0,
      item: { type: "message", role: "assistant", id: "m" },
    },
    { type: "response.output_text.delta", output_index: 0, item_id: "m", delta: streamed },
    {
      type: "response.completed",
      response: { id: "r", status: "completed", output: [msg(final)] },
    },
  ];
  const chunks: string[] = [];
  const result = await parseResponsesSseStream(
    new ReadableStream({
      start(c) {
        c.enqueue(
          new TextEncoder().encode(events.map((e) => `data: ${JSON.stringify(e)}\n\n`).join("")),
        );
        c.close();
      },
    }),
    final.length,
    (delta) => {
      chunks.push(delta);
    },
  );
  expect(chunks.join("")).toBe(final);
  expect(result).toMatchObject({
    text: final,
    completed: true,
    truncated: false,
    observedOutputChars: final.length,
  });
  expect(result.protocolViolations).toEqual([]);
});

test("an empty final text after streamed text is a violation", async () => {
  const { seen, result } = await run([]);
  expect(seen).toBe("Ответ");
  expect(result.text).toBe("Ответ");
  expect(result.protocolViolations).toEqual(["text_mismatch"]);
});

test.each([5, 6, 100])("a terminal tail uses the remaining budget once at %i", async (limit) => {
  const events = [
    { type: "response.output_item.added", output_index: 0, item: msg("") },
    { type: "response.output_text.delta", output_index: 0, delta: "abc" },
    { type: "response.completed", response: { output: [msg("abcdef")] } },
  ];
  const chunks: string[] = [];
  const result = await parseResponsesSseStream(
    streamOf(events.map((e) => `data: ${JSON.stringify(e)}\n\n`).join("")),
    limit,
    (delta) => {
      chunks.push(delta);
    },
    undefined,
    { enforceProtocol: true },
  );
  expect(chunks.join("")).toBe("abcdef".slice(0, limit));
  expect(result).toMatchObject({
    text: chunks.join(""),
    completed: limit >= 6,
    truncated: limit < 6,
    observedOutputChars: Math.min(limit, 6),
  });
});
