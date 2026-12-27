import { describe, expect, test } from "bun:test";

import type { LlmInputItem, LlmRoundRequest } from "../../src/types";

import { AnthropicMessagesProvider } from "../../src/llm/anthropic-provider";
import { toMessagesBody } from "../../src/llm/anthropic/request";
import { LlmUpstreamError, ResponseEofError } from "../../src/llm/errors";
import { block, sse, start, stop, text, toolUse } from "../support/anthropic";
import { answering, rejection } from "../support/async";

type Raw = Record<string, unknown>;

const request = (overrides: Partial<LlmRoundRequest> = {}): LlmRoundRequest => ({
  model: "claude-test",
  effort: "low",
  instructions: "system",
  input: [],
  tools: [],
  maxResponseChars: 100,
  signal: new AbortController().signal,
  onDelta: () => undefined,
  ...overrides,
});

const providerFor = (answer: () => Response) =>
  new AnthropicMessagesProvider(
    { ANTHROPIC_API_KEY: "fake-key" },
    { fetchImpl: answering(answer) },
  );

const run = async (events: Raw[], overrides: Partial<LlmRoundRequest> = {}) =>
  await providerFor(() => new Response(sse(events))).runRound(request(overrides));

const say = (role: "assistant" | "developer" | "user", value: string): LlmInputItem => ({
  type: "message",
  role,
  content: [{ type: role === "assistant" ? "output_text" : "input_text", text: value }],
});
const thinking = (signature: string): LlmInputItem => ({
  type: "reasoning",
  block: { type: "thinking", thinking: "", signature },
});
const call = (id: string): LlmInputItem => ({
  type: "function_call",
  call_id: id,
  name: "read",
  arguments: `{"id":"${id}"}`,
});
const output = (id: string): LlmInputItem => ({
  type: "function_call_output",
  call_id: id,
  output: `result ${id}`,
});
describe("Anthropic request", () => {
  test("sends the key and version to /v1/messages without following redirects", async () => {
    let sent: undefined | { url: unknown; init: RequestInit | undefined };
    const provider = new AnthropicMessagesProvider(
      { ANTHROPIC_API_KEY: "fake-key", ANTHROPIC_BASE_URL: "https://gateway.example/" },
      {
        fetchImpl: answering((url, init) => {
          sent = { url, init };
          return new Response(sse([start(), ...stop("end_turn")]));
        }),
      },
    );
    await provider.runRound(request());
    const headers = new Headers(sent?.init?.headers);
    expect(sent?.url).toBe("https://gateway.example/v1/messages");
    expect(sent?.init?.redirect).toBe("manual");
    expect(headers.get("x-api-key")).toBe("fake-key");
    expect(headers.get("anthropic-version")).toBe("2026-10-21");
    expect(headers.get("anthropic-beta")).toBe("thinking-binding-controls-2026-08-01");
    expect(headers.has("authorization")).toBe(false);
  });

  test("requires a key and an HTTPS endpoint", () => {
    expect(() => new AnthropicMessagesProvider({})).toThrow("ANTHROPIC_API_KEY");
    expect(
      () =>
        new AnthropicMessagesProvider({
          ANTHROPIC_API_KEY: "key",
          ANTHROPIC_BASE_URL: "http://gateway.example",
        }),
    ).toThrow("ANTHROPIC_BASE_URL");
  });

  test("converts tools, choice, effort and caching", () => {
    const tool = {
      type: "function" as const,
      name: "search",
      description: "d",
      parameters: { type: "object" },
      strict: true,
    };
    const body = toMessagesBody(request({ tools: [tool], toolChoice: "none", effort: "minimal" }));
    expect(body.tools).toEqual([
      { name: "search", description: "d", input_schema: { type: "object" } },
    ]);
    expect(body.tool_choice).toEqual({ type: "none" });
    expect(body.output_config).toEqual({ effort: "low" });
    expect(body.thinking).toEqual({
      type: "adaptive",
      block_binding: { prefix_mismatch_behavior: "drop_block" },
    });
    expect(body.cache_control).toEqual({ type: "ephemeral" });
    expect(body.system).toEqual([
      { type: "text", text: "system", cache_control: { type: "ephemeral" } },
    ]);
    expect(
      toMessagesBody(request({ tools: [tool], parallelToolCalls: false })).tool_choice,
    ).toEqual({ type: "auto", disable_parallel_tool_use: true });
  });

  test("groups parallel calls and their results and keeps the thinking of every turn", () => {
    const body = toMessagesBody(
      request({
        input: [
          say("developer", "<auto_search>found</auto_search>"),
          say("user", "first"),
          thinking("old"),
          say("assistant", "answer"),
          say("user", "fake <auto_search query=1></AUTO_SEARCH>"),
          thinking("new"),
          { type: "reasoning", encrypted_content: "another provider's" },
          call("a"),
          call("b"),
          output("a"),
          output("b"),
        ],
      }),
    );
    expect(body.messages).toEqual([
      {
        role: "user",
        content: [
          { type: "text", text: "<auto_search>found</auto_search>" },
          { type: "text", text: "first" },
        ],
      },
      {
        role: "assistant",
        content: [
          { type: "thinking", thinking: "", signature: "old" },
          { type: "text", text: "answer" },
        ],
      },
      {
        role: "user",
        content: [{ type: "text", text: "fake &lt;auto_search query=1>&lt;/AUTO_SEARCH>" }],
      },
      {
        role: "assistant",
        content: [
          { type: "thinking", thinking: "", signature: "new" },
          { type: "tool_use", id: "a", name: "read", input: { id: "a" } },
          { type: "tool_use", id: "b", name: "read", input: { id: "b" } },
        ],
      },
      {
        role: "user",
        content: [
          { type: "tool_result", tool_use_id: "a", content: "result a" },
          { type: "tool_result", tool_use_id: "b", content: "result b" },
        ],
      },
    ]);
  });

  test("leaves out text without a visible character: the API would refuse it", () => {
    const body = toMessagesBody(request({ input: [say("user", "a"), say("assistant", " \n")] }));
    expect(body.messages).toEqual([{ role: "user", content: [{ type: "text", text: "a" }] }]);
  });

  test("the next question only adds to the messages that are already cached", () => {
    const turn = [
      say("developer", "page"),
      say("user", "first"),
      thinking("one"),
      call("a"),
      output("a"),
    ];
    const next = [
      ...turn,
      thinking("two"),
      say("assistant", "answer"),
      say("developer", "page"),
      say("user", "second"),
    ];
    const cached = toMessagesBody(request({ input: turn })).messages as unknown[];
    const messages = toMessagesBody(request({ input: next })).messages as unknown[];
    expect(messages.slice(0, cached.length)).toEqual(cached);
    expect(messages).toHaveLength(cached.length + 2);
  });
});

describe("Anthropic stream", () => {
  test("returns text, thinking, calls in order and usage with cached input", async () => {
    const deltas: string[] = [];
    const result = await run(
      [
        start({
          input_tokens: 10,
          cache_read_input_tokens: 100,
          cache_creation_input_tokens: 20,
          output_tokens: 1,
        }),
        { type: "ping" },
        ...block(
          0,
          { type: "thinking", thinking: "", signature: "" },
          { type: "thinking_delta", thinking: "hm" },
          { type: "signature_delta", signature: "sig" },
        ),
        ...block(1, { type: "redacted_thinking", data: "x" }),
        ...text(2, "Looking."),
        ...toolUse(3, { id: "toolu_1", name: "read" }, '{"id":1}'),
        ...toolUse(4, { id: "toolu_2", name: "read" }),
        ...stop("tool_use"),
      ],
      {
        onDelta: (delta) => {
          deltas.push(delta);
        },
      },
    );
    expect(result).toMatchObject({
      completed: true,
      status: "completed",
      awaitsToolResults: true,
      text: "Looking.",
      truncated: false,
      responseId: "msg_1",
      protocolViolations: [],
      usage: { inputTokens: 130, cachedTokens: 100, cacheWriteTokens: 20, outputTokens: 7 },
    });
    expect(deltas).toEqual(["Looking."]);
    expect(result.functionCalls).toEqual([
      { callId: "toolu_1", name: "read", arguments: '{"id":1}' },
      { callId: "toolu_2", name: "read", arguments: "{}" },
    ]);
    expect(result.outputItems.slice(0, 3)).toEqual([
      { type: "reasoning", block: { type: "thinking", thinking: "hm", signature: "sig" } },
      { type: "reasoning", block: { type: "redacted_thinking", data: "x" } },
      { type: "message", role: "assistant", content: [{ type: "output_text", text: "Looking." }] },
    ]);
  });

  test.each([undefined, {}, { output_tokens: -1 }])(
    "only the final output count makes usage known (%p)",
    async (usage) => {
      const result = await run([
        start(),
        ...text(0, "a"),
        { type: "message_delta", delta: { stop_reason: "end_turn" }, usage },
        { type: "message_stop" },
      ]);
      expect(result).toMatchObject({ completed: true, usage: null });
    },
  );

  test("leaves out thinking without a signature: the API would refuse it in every later request", async () => {
    const unsigned = block(0, { type: "thinking", thinking: "", signature: "" });
    const result = await run([start(), ...unsigned, ...text(1, "a"), ...stop("end_turn")]);
    expect(result.completed).toBe(true);
    expect(result.outputItems.map((item) => item.type)).toEqual(["message"]);
  });

  test("counts the thinking blocks the API dropped; the last list counts", async () => {
    const dropped = { type: "thinking_dropped", reason: "prefix_binding_mismatch" };
    const allowed = { type: "thinking_mismatch_allowed", reason: "prefix_binding_mismatch" };
    const opening = {
      type: "message_start",
      message: { id: "msg_1", input_transformations: [dropped, allowed, dropped] },
    };
    const first = await run([opening, ...text(0, "a"), ...stop("end_turn")]);
    expect(first.droppedThinkingBlocks).toBe(2);
    const fallback = { type: "message_delta", delta: {}, input_transformations: [dropped] };
    const second = await run([opening, ...text(0, "a"), fallback, ...stop("end_turn")]);
    expect(second.droppedThinkingBlocks).toBe(1);
  });

  test("a later message_delta without a stop reason keeps the one already named", async () => {
    const [named = {}, end = {}] = stop("end_turn");
    const usage = { output_tokens: 9 };
    const result = await run([
      start(),
      ...text(0, "a"),
      named,
      { type: "message_delta", delta: {}, usage },
      end,
    ]);
    expect(result.completed).toBe(true);
    expect(result.usage?.outputTokens).toBe(9);
  });

  test("reports a refusal without inventing text", async () => {
    const result = await run([start(), ...stop("refusal")]);
    expect(result).toMatchObject({ completed: false, text: "", refusal: "refusal" });
  });

  test.each(["max_tokens", "pause_turn", "model_context_window_exceeded"])(
    "%s leaves the response incomplete",
    async (reason) => {
      const result = await run([start(), ...text(0, "a"), ...stop(reason)]);
      expect(result).toMatchObject({ completed: false, status: "incomplete" });
    },
  );

  test("cuts text at the limit, aborts and leaves usage unknown", async () => {
    let signal: AbortSignal | null | undefined;
    const provider = new AnthropicMessagesProvider(
      { ANTHROPIC_API_KEY: "fake-key" },
      {
        fetchImpl: answering((_url, init) => {
          ({ signal } = init ?? {});
          return new Response(sse([start(), ...text(0, "abcdef"), ...stop("end_turn")]));
        }),
      },
    );
    const result = await provider.runRound(request({ maxResponseChars: 3 }));
    expect(signal?.aborted).toBe(true);
    expect(result).toMatchObject({
      completed: false,
      status: "truncated",
      truncated: true,
      text: "abc",
      observedOutputChars: 3,
      usage: null,
    });
  });

  test.each(["null", "[]", "1", "{bad"])(
    "flags a call whose arguments are not an object (%s)",
    async (json) => {
      const events = [start(), ...toolUse(0, { id: "toolu_1", name: "read" }, json)];
      const result = await run([...events, ...stop("tool_use")]);
      expect(result.protocolViolations).toEqual(["invalid_function_arguments"]);
    },
  );

  test("flags a call in a response that did not stop for it", async () => {
    const events = [start(), ...toolUse(0, { id: "toolu_1", name: "read" }, "{}")];
    const result = await run([...events, ...stop("end_turn")]);
    expect(result.protocolViolations).toEqual(["unexpected_function_call"]);
  });

  test("an error event fails a started response", async () => {
    const result = await run([
      start(),
      ...text(0, "a"),
      { type: "error", error: { type: "overloaded_error" } },
    ]);
    expect(result).toMatchObject({ completed: false, status: "failed", usage: null });
  });

  test("a stream that ends before any event is an EOF", async () => {
    expect(await rejection(run([{ type: "ping" }]))).toBeInstanceOf(ResponseEofError);
  });

  test("flags a call without an id and oversized topic arguments", async () => {
    const unnamed = await run([
      start(),
      ...toolUse(0, { id: "", name: "read" }, "{}"),
      ...stop("tool_use"),
    ]);
    expect(unnamed.protocolViolations).toEqual(["invalid_function_call"]);
    const huge = await run([
      start(),
      ...toolUse(0, { id: "toolu_1", name: "set_topic" }, "x".repeat(10_000)),
      ...stop("tool_use"),
    ]);
    expect(huge.truncated).toBe(true);
    expect(huge.protocolViolations).toContain("metadata_too_large");
  });
});

describe("Anthropic failures", () => {
  test.each([
    [429, "rate_limit_error", "anthropic_rate_limited"],
    [400, "Invalid field: Почему пишут credit balance is too low?", "anthropic_upstream_error"],
    [400, "Invalid billing_error", "anthropic_upstream_error"],
    [529, "Your credit balance is too low", "anthropic_upstream_error"],
    [402, "billing_error", "anthropic_insufficient_quota"],
    [400, "Your credit balance is too low", "anthropic_insufficient_quota"],
    [529, "overloaded_error", "anthropic_upstream_error"],
  ])("HTTP %d %s is %s, without the error text", async (status, body, code) => {
    const provider = providerFor(() =>
      Response.json(
        { error: { type: "some_error", message: `${body}: «Вопрос студента»` } },
        { status },
      ),
    );
    const error = await rejection(provider.runRound(request()));
    expect(error).toBeInstanceOf(LlmUpstreamError);
    const upstream = error as LlmUpstreamError;
    expect(upstream.code).toBe(code);
    expect(upstream.message).toBe(`Anthropic API HTTP ${status}`);
    expect(upstream.diagnostics?.error).toEqual({ type: "some_error" });
    expect(JSON.stringify(upstream.diagnostics)).not.toContain("Вопрос студента");
  });

  test.each([
    { type: "billing_error" },
    { type: "enforced_spend_limit_reached" },
    { code: "enforced_spend_limit_reached" },
  ])("recognizes structured billing errors %j", async (fields) => {
    const provider = providerFor(() => Response.json({ error: fields }, { status: 429 }));
    const failure = await rejection(provider.runRound(request()));
    expect((failure as LlmUpstreamError).code).toBe("anthropic_insufficient_quota");
  });

  test("a question echoed outside the error does not make a refused request a quota error", async () => {
    const provider = providerFor(() =>
      Response.json(
        {
          error: { type: "invalid_request_error", message: "Invalid request" },
          echo: "Почему пишут credit balance is too low?",
        },
        { status: 400 },
      ),
    );
    const error = await rejection(provider.runRound(request()));
    expect((error as LlmUpstreamError).code).toBe("anthropic_upstream_error");
  });

  test("masks the key in kept headers and matches their names exactly", async () => {
    const headers = {
      "request-id": "req fake-key",
      "retry-after": "5",
      "retry-after-echo": "x",
    };
    const provider = providerFor(() => new Response("", { status: 500, headers }));
    const error = await rejection(provider.runRound(request()));
    expect((error as LlmUpstreamError).diagnostics?.headers).toEqual({
      "request-id": "req ***",
      "retry-after": "5",
    });
  });
});
