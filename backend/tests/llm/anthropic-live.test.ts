import { expect, test } from "bun:test";

import type { LlmInputItem, LlmRoundRequest, LlmRoundResult } from "../../src/types";

import { turnTools } from "../../src/chat/agent/tool-calls";
import { metadataPrompt } from "../../src/chat/system-prompt";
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

const ask = (text: string): LlmInputItem => ({
  type: "message",
  role: "user",
  content: [{ type: "input_text", text }],
});
/** The items of a round and an accepted result for each of its calls. */
const replay = ({ outputItems, functionCalls }: LlmRoundResult): LlmInputItem[] => [
  ...outputItems,
  ...functionCalls.map(
    ({ callId }): LlmInputItem => ({
      type: "function_call_output",
      call_id: callId,
      output: '{"ok":true}',
    }),
  ),
];

live(
  "Anthropic live: the topic before the answer, the rest after it, then a question that keeps the thinking",
  async () => {
    const base = {
      instructions: metadataPrompt("before-answer"),
      tools: turnTools("before-answer"),
    };
    const input = [ask("Почему 2+2=4? Ответь коротко, конспекты не читай.")];
    const rounds: LlmRoundResult[] = [];
    // The service calls may take one round or two; the answer comes after them.
    do {
      const round = await provider().runRound(
        request({ ...base, input: [...input], signal: AbortSignal.timeout(30_000) }),
      );
      rounds.push(round);
      input.push(...replay(round));
    } while (rounds.at(-1)?.awaitsToolResults === true && rounds.length < 4);
    expect(rounds.flatMap((r) => r.functionCalls).map(({ name }) => name)).toContain("set_topic");
    expect(rounds.at(-1)?.text.trim()).not.toBe("");
    const next = await provider().runRound(
      request({
        ...base,
        input: [...input, ask("А 3+3? Ответь коротко.")],
        signal: AbortSignal.timeout(30_000),
      }),
    );
    for (const round of [...rounds, next]) {
      expect(round.completed).toBe(true);
      expect(round.protocolViolations).toEqual([]);
      expect(round.droppedThinkingBlocks).toBe(0);
    }
  },
  160_000,
);
