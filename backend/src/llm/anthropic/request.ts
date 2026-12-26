/*
Converts the loop's history (OpenAI Responses items) into a Messages API request body.
The reverse direction is `stream.ts`.
*/
import type { LlmInputItem, LlmRoundRequest } from "../../types";

import { isNonEmpty } from "../../text";

/** The largest answer plus thinking of one round; `maxResponseChars` bounds the visible text. */
const MAX_OUTPUT_TOKENS = 32_000;

type Block = Record<string, unknown>;
type Message = { role: "assistant" | "user"; content: Block[] };
type Turn = { role: Message["role"]; block: Block };

/**
The system prompt trusts `<auto_search>` because only the system writes it. Here the developer's
items travel in the student's role, so the student's own text must not carry that tag.
*/
const defang = (text: string): string => text.replaceAll(/<(?=\/?auto_search)/giu, "&lt;");

/** Empty text blocks are rejected by the API, so they are left out. */
function textBlocks(item: LlmInputItem & { type: "message" }): Turn[] {
  const role = item.role === "assistant" ? "assistant" : "user";
  return item.content
    .filter((part) => isNonEmpty(part.text))
    .map((part) => ({
      role,
      block: { type: "text", text: item.role === "user" ? defang(part.text) : part.text },
    }));
}

function parseArguments(raw: string): unknown {
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    // Only a response that was cut off or refused holds broken arguments.
    return {};
  }
}

function itemBlocks(item: LlmInputItem): Turn[] {
  switch (item.type) {
    case "message": {
      return textBlocks(item);
    }
    case "function_call": {
      const input = parseArguments(item.arguments);
      return [
        {
          role: "assistant",
          block: { type: "tool_use", id: item.call_id, name: item.name, input },
        },
      ];
    }
    case "function_call_output": {
      const block = { type: "tool_result", tool_use_id: item.call_id, content: item.output };
      return [{ role: "user", block }];
    }
    case "reasoning": {
      const { block } = item;
      return block === undefined ? [] : [{ role: "assistant", block: block as Block }];
    }
  }
}

/**
Consecutive blocks of one role form one message, so parallel calls share an assistant message and
their results the next user message.

Thinking of every turn is sent back unchanged: leaving out an earlier turn's thinking would change the
prefix, and the next question would pay again for all the tool results that turn has cached. The history
replays a turn's items only after the exact prefix that produced them (`chat/history.ts`).
*/
export function toMessages(input: readonly LlmInputItem[]): Message[] {
  const messages: Message[] = [];
  for (const item of input) {
    for (const { role, block } of itemBlocks(item)) {
      const last = messages.at(-1);
      if (last?.role === role) {
        last.content.push(block);
      } else {
        messages.push({ role, content: [block] });
      }
    }
  }
  return messages;
}

function toToolChoice(req: LlmRoundRequest): Block {
  const type = req.toolChoice ?? "auto";
  const isSingle = type === "auto" && req.parallelToolCalls === false;
  return { type, ...(isSingle && { disable_parallel_tool_use: true }) };
}

/** The policy's efforts include OpenAI's `none` and `minimal`; the nearest here is `low`. */
const toEffort = (effort: string): string =>
  effort === "none" || effort === "minimal" ? "low" : effort;

/** The beta that accepts `thinking.block_binding`. */
export const THINKING_BINDING_BETA = "thinking-binding-controls-2026-08-01";

export function toMessagesBody(req: LlmRoundRequest): Block {
  return {
    model: req.model,
    max_tokens: MAX_OUTPUT_TOKENS,
    stream: true,
    // A thinking block is bound to the prefix and the account that produced it. After a new system prompt or key
    // the API drops the old blocks; by default it would refuse every further question of the thread.
    thinking: { type: "adaptive", block_binding: { prefix_mismatch_behavior: "drop_block" } },
    output_config: { effort: toEffort(req.effort) },
    // Two cache breakpoints: the static prefix (tools, then system) shared by every thread, and
    // the end of the conversation, which the next round and the next question read back.
    cache_control: { type: "ephemeral" },
    system: [{ type: "text", text: req.instructions, cache_control: { type: "ephemeral" } }],
    // `strict` is not sent: its schema subset rejects keywords the tools use (`maxLength`).
    ...(req.tools.length > 0 && {
      tools: req.tools.map(({ name, description, parameters }) => ({
        name,
        description,
        input_schema: parameters,
      })),
      tool_choice: toToolChoice(req),
    }),
    messages: toMessages(req.input),
  };
}
