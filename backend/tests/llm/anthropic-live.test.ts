import { expect, test } from "bun:test";

import type { LlmRoundRequest } from "../../src/types";

import { AnthropicMessagesProvider } from "../../src/llm/anthropic-provider";
import { isNonEmpty } from "../../src/text";

/** An environment variable may be set to an empty string, which means unset here. */
const textOr = (value: string | undefined, fallback: string) =>
  isNonEmpty(value) ? value : fallback;

// Explicit opt-in: these tests call the real configured endpoint and spend API tokens.
const live = process.env.ANTHROPIC_LIVE_TESTS === "1" ? test : test.skip;
const provider = () =>
  new AnthropicMessagesProvider({
    ANTHROPIC_API_KEY: process.env.ANTHROPIC_API_KEY,
    ANTHROPIC_BASE_URL: process.env.ANTHROPIC_BASE_URL,
  });
const request = (overrides: Partial<LlmRoundRequest> = {}): LlmRoundRequest => ({
  model: textOr(process.env.ANTHROPIC_TEST_MODEL, "claude-haiku-5-5"),
  effort: textOr(process.env.ANTHROPIC_TEST_EFFORT, "low"),
  instructions: "Be concise. Follow the user instruction exactly.",
  input: [
    {
      type: "message",
      role: "user",
      content: [{ type: "input_text", text: "Reply with exactly: 42" }],
    },
  ],
  tools: [],
  maxResponseChars: 1000,
  signal: AbortSignal.timeout(30_000),
  onDelta: () => undefined,
  ...overrides,
});

live(
  "Anthropic live: streams a short answer and reports usage",
  async () => {
    const result = await provider().runRound(request());
    expect(result.completed).toBe(true);
    expect(result.text.trim()).toBe("42");
    expect(result.usage?.inputTokens).toBeGreaterThan(0);
    expect(result.usage?.outputTokens).toBeGreaterThan(0);
  },
  35_000,
);

live(
  "Anthropic live: calls a tool and continues with its result",
  async () => {
    const base = request({
      input: [
        {
          type: "message",
          role: "user",
          content: [{ type: "input_text", text: "Call get_number and reply with its result." }],
        },
      ],
      tools: [
        {
          type: "function",
          name: "get_number",
          description: "Returns the number.",
          parameters: { type: "object", properties: {} },
        },
      ],
    });
    const first = await provider().runRound(base);
    const call = first.functionCalls[0];
    expect(call?.name).toBe("get_number");
    const second = await provider().runRound({
      ...base,
      // The first round has used up part of its own timeout.
      signal: AbortSignal.timeout(30_000),
      input: [
        ...base.input,
        ...first.outputItems,
        { type: "function_call_output", call_id: call?.callId ?? "", output: "1729" },
      ],
    });
    expect(second.completed).toBe(true);
    expect(second.text).toContain("1729");
  },
  70_000,
);
