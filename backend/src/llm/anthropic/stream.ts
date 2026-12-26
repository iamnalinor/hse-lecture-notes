/*
The state of one streamed Messages API response, turned back into the loop's Responses items.
*/
import type { LlmInputItem, LlmRoundResult } from "../../types";

import { MAX_METADATA_ARGUMENTS_CHARS } from "../../chat/metadata-tools";
import { isNonEmpty } from "../../text";
import { ResponseEofError } from "../errors";
import { object, type Raw } from "../json";
import { readSse, type SseSink } from "../sse-reader";
import { toRoundUsage } from "./usage";

export type StreamOptions = {
  maxResponseChars: number;
  onDelta: (delta: string) => void;
  onTruncateAbort: () => void;
};

/** One content block as its start event and deltas build it. */
class ContentBlock {
  text = "";
  json = "";
  signature = "";

  constructor(readonly start: Raw) {}

  /** `text` is what fitted the response limit of a text delta. */
  append(text: string, delta: Raw): void {
    this.text += text + asString(delta.thinking);
    this.signature += asString(delta.signature);
    this.json += asString(delta.partial_json);
  }
}

const asString = (value: unknown): string => (typeof value === "string" ? value : "");

const textOr = (value: unknown, fallback: string): string => {
  const text = asString(value);
  return isNonEmpty(text) ? text : fallback;
};

/** Stop reasons after which the response can be used; a refusal is reported by its own field. */
const COMPLETE_STOPS = new Set(["end_turn", "stop_sequence", "tool_use"]);

class MessageAccumulator implements SseSink {
  private readonly blocks = new Map<number, ContentBlock>();
  private usage: Raw = {};
  private stopReason = "";
  private stopDetails: null | Raw = null;
  private responseId: string | undefined;
  private droppedThinkingBlocks = 0;
  private streamedText = "";
  private observedOutputChars = 0;
  private readonly violations: string[] = [];
  private hasFailed = false;
  sawEvent = false;
  terminal = false;
  truncated = false;

  constructor(private readonly options: StreamOptions) {}

  /** Counts a text delta against the response limit and forwards what fits. */
  private emit(delta: string): string {
    const { maxResponseChars, onDelta } = this.options;
    const fitting = delta.slice(0, Math.max(0, maxResponseChars - this.observedOutputChars));
    this.observedOutputChars += fitting.length;
    this.streamedText += fitting;
    onDelta(fitting);
    if (fitting.length < delta.length) {
      this.truncate();
    }
    return fitting;
  }

  /** Citations and future delta types carry nothing the loop reads. */
  private onBlockDelta(block: ContentBlock, delta: Raw): void {
    const addedText = delta.type === "text_delta" ? this.emit(asString(delta.text)) : "";
    block.append(addedText, delta);
    const isOversizedTopic =
      block.start.name === "set_topic" && block.json.length > MAX_METADATA_ARGUMENTS_CHARS;
    if (isOversizedTopic) {
      this.truncate("metadata_too_large");
    }
  }

  private onContentEvent(evt: Raw, type: string): void {
    const index = typeof evt.index === "number" ? evt.index : -1;
    if (type === "content_block_start") {
      const start = object(evt.content_block) ?? {};
      this.blocks.set(index, new ContentBlock(start));
      return;
    }
    const block = this.blocks.get(index);
    const delta = object(evt.delta);
    if (block === undefined || delta === null) {
      this.violations.push("unidentified_delta");
      return;
    }
    this.onBlockDelta(block, delta);
  }

  /** `drop_block` hides a changed prefix from the thread; this list of the beta is the only trace of it. */
  private readTransformations(raw: unknown): void {
    if (Array.isArray(raw)) {
      this.droppedThinkingBlocks = raw.filter(
        (entry) => object(entry)?.type === "thinking_dropped",
      ).length;
    }
  }

  /** Its `output_tokens` is a preliminary count: only `message_delta` has the final one. */
  private onMessageStart(message: null | Raw): void {
    this.responseId = typeof message?.id === "string" ? message.id : undefined;
    const { output_tokens: _preliminary, ...usage } = object(message?.usage) ?? {};
    this.usage = usage;
    this.readTransformations(message?.input_transformations);
  }

  private onMessageEvent(evt: Raw, type: string): void {
    switch (type) {
      case "message_start": {
        this.onMessageStart(object(evt.message));
        break;
      }
      case "message_delta": {
        const delta = object(evt.delta);
        // A stream may have several of these events, and only one of them names the stop reason.
        this.stopReason = textOr(delta?.stop_reason, this.stopReason);
        this.stopDetails = object(delta?.stop_details) ?? this.stopDetails;
        Object.assign(this.usage, object(evt.usage));
        // After a server-side fallback the list here replaces the first one.
        this.readTransformations(evt.input_transformations);

        break;
      }
      case "message_stop": {
        this.terminal = true;

        break;
      }
      case "error": {
        this.terminal = true;
        this.hasFailed = true;

        break;
      }
      // No default
    }
  }

  private parse(raw: string): null | Raw {
    try {
      const evt = object(JSON.parse(raw));
      if (evt === null) {
        this.violations.push("invalid_event");
      }
      return evt;
    } catch {
      this.violations.push("invalid_event_json");
      return null;
    }
  }

  private status(): string {
    if (this.truncated) {
      return "truncated";
    }
    if (this.hasFailed) {
      return "failed";
    }
    return COMPLETE_STOPS.has(this.stopReason) ? "completed" : "incomplete";
  }

  truncate(violation?: string): void {
    if (isNonEmpty(violation)) {
      this.violations.push(violation);
    }
    this.truncated = true;
    this.options.onTruncateAbort();
  }

  process(raw: string): void {
    if (this.terminal || this.truncated || !isNonEmpty(raw.trim())) {
      return;
    }
    const evt = this.parse(raw);
    if (evt === null) {
      return;
    }
    const type = asString(evt.type);
    this.sawEvent ||= type === "error" || type.startsWith("message_");
    if (type === "content_block_start" || type === "content_block_delta") {
      this.onContentEvent(evt, type);
    } else {
      this.onMessageEvent(evt, type);
    }
  }

  result(hasTransportFailed: boolean): LlmRoundResult {
    const content = toOutput(this.blocks.values().toArray(), this.violations);
    const status = this.status();
    if (
      status === "completed" &&
      content.functionCalls.length > 0 &&
      this.stopReason !== "tool_use"
    ) {
      this.violations.push("unexpected_function_call");
    }
    const refusal =
      this.stopReason === "refusal" ? textOr(this.stopDetails?.explanation, "refusal") : undefined;
    return {
      completed: status === "completed" && this.terminal && !hasTransportFailed,
      status,
      text: this.streamedText,
      truncated: this.truncated,
      awaitsToolResults: this.stopReason === "tool_use",
      observedOutputChars: this.observedOutputChars,
      droppedThinkingBlocks: this.droppedThinkingBlocks,
      outputItems: content.outputItems,
      functionCalls: content.functionCalls,
      // The counts are final only once `message_delta` has named the stop reason.
      usage: isNonEmpty(this.stopReason) ? toRoundUsage(this.usage) : null,
      responseId: this.responseId,
      protocolViolations: [...new Set(this.violations)],
      ...(refusal !== undefined && { refusal }),
    };
  }
}

type Output = Pick<LlmRoundResult, "functionCalls" | "outputItems">;

function isJsonObject(json: string): boolean {
  try {
    return object(JSON.parse(json)) !== null;
  } catch {
    return false;
  }
}

/** The API takes a call back only with an object as its input, so any other one must not reach the history. */
function addToolUse(block: ContentBlock, out: Output, violations: string[]): void {
  const { id, name } = block.start;
  if (typeof id !== "string" || typeof name !== "string" || !isNonEmpty(id) || !isNonEmpty(name)) {
    violations.push("invalid_function_call");
    return;
  }
  const json = isNonEmpty(block.json) ? block.json : "{}";
  if (!isJsonObject(json)) {
    violations.push("invalid_function_arguments");
  }
  out.outputItems.push({ type: "function_call", call_id: id, name, arguments: json });
  out.functionCalls.push({
    callId: id,
    name,
    arguments: name === "suggest_reply" ? json.slice(0, MAX_METADATA_ARGUMENTS_CHARS + 1) : json,
  });
}

/**
Keeps a thinking block as the API will want it back. One without a signature is left out: every later request of the
thread would be refused with it.
*/
function thinkingItems({ start, text, signature }: ContentBlock): LlmInputItem[] {
  if (start.type === "redacted_thinking") {
    return [{ type: "reasoning", block: start }];
  }
  return isNonEmpty(signature)
    ? [{ type: "reasoning", block: { type: "thinking", thinking: text, signature } }]
    : [];
}

function addBlock(block: ContentBlock, out: Output, violations: string[]): void {
  switch (block.start.type) {
    case "thinking":
    case "redacted_thinking": {
      out.outputItems.push(...thinkingItems(block));
      break;
    }
    case "text": {
      const content = [{ type: "output_text" as const, text: block.text }];
      out.outputItems.push({ type: "message", role: "assistant", content });
      break;
    }
    case "tool_use": {
      addToolUse(block, out, violations);
      break;
    }
    default: {
      violations.push("unknown_output_item");
    }
  }
}

/** The response's content blocks, in their order, as Responses items. */
function toOutput(blocks: ContentBlock[], violations: string[]): Output {
  const out: Output = { outputItems: [], functionCalls: [] };
  for (const block of blocks) {
    addBlock(block, out, violations);
  }
  return out;
}

export async function parseMessagesSseStream(
  body: ReadableStream<Uint8Array>,
  options: StreamOptions,
): Promise<LlmRoundResult> {
  const acc = new MessageAccumulator(options);
  const { transportFailed } = await readSse(body.getReader(), acc);
  if (!acc.sawEvent) {
    throw new ResponseEofError();
  }
  return acc.result(transportFailed);
}
