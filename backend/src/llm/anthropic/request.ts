/*
Converts the loop's history (OpenAI Responses items) into a Messages API request body.
The reverse direction is `stream.ts`.
*/
import type { LlmInputItem, LlmRoundRequest } from "../../types";

import { METADATA_TOOL_NAMES } from "../../chat/metadata-tools";
import { isNonEmpty } from "../../text";

/** The largest answer plus thinking of one round; `maxResponseChars` bounds the visible text. */
const MAX_OUTPUT_TOKENS = 32_000;

/**
Claude may return text written before a tool call as hidden thinking, so the service calls have to
come first. Added here: the shared prompt, which OpenAI caches, stays as it is.
*/
const SERVICE_CALLS_FIRST =
  "Порядок служебных вызовов: set_topic и suggest_reply делай до ответа, не рядом с его текстом. Сначала вызов, а после его результата — весь ответ целиком. Ничего из того, что должен увидеть студент, не пиши перед вызовом инструмента.";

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

function itemBlocks(item: LlmInputItem, hasThinking: boolean): Turn[] {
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
      return hasThinking && block !== undefined
        ? [{ role: "assistant", block: block as Block }]
        : [];
    }
  }
}

/**
Consecutive blocks of one role form one message, so parallel calls share an assistant message and
their results the next user message.

Thinking is sent back only within the current turn (after the student's last message), where a tool
result needs it. A thinking block is valid only after the exact prefix that produced it, and earlier
turns change under it (trimmed history, a new system prompt after a deploy); leaving out all of an
earlier turn's thinking is always accepted.
*/
export function toMessages(input: readonly LlmInputItem[]): Message[] {
  const turnStart = input.findLastIndex((item) => item.type === "message" && item.role === "user");
  const messages: Message[] = [];
  for (const [index, item] of input.entries()) {
    const turns = itemBlocks(item, index > turnStart);
    for (const { role, block } of turns) {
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

/** The breakpoint sits on the last block: tools and the system prompt are shared by every thread. */
function systemBlocks(req: LlmRoundRequest): Block[] {
  const hasServiceTools = req.tools.some((tool) => METADATA_TOOL_NAMES.has(tool.name));
  const texts = [req.instructions, ...(hasServiceTools ? [SERVICE_CALLS_FIRST] : [])];
  return texts.map((text, index) => ({
    type: "text",
    text,
    ...(index === texts.length - 1 && { cache_control: { type: "ephemeral" } }),
  }));
}

/** The policy's efforts include OpenAI's `none` and `minimal`; the nearest here is `low`. */
const toEffort = (effort: string): string =>
  effort === "none" || effort === "minimal" ? "low" : effort;

export function toMessagesBody(req: LlmRoundRequest): Block {
  return {
    model: req.model,
    max_tokens: MAX_OUTPUT_TOKENS,
    stream: true,
    thinking: { type: "adaptive" },
    output_config: { effort: toEffort(req.effort) },
    // Two cache breakpoints: the static prefix (tools, then system) shared by every thread, and
    // the end of the conversation, which the next round and the next question read back.
    cache_control: { type: "ephemeral" },
    system: systemBlocks(req),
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
