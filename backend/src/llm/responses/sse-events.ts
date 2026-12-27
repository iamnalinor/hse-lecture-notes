import type { RoundTokenUsage } from "../../types";

import { MAX_METADATA_ARGUMENTS_CHARS } from "../../chat/metadata-tools";
import { isNonEmpty } from "../../text";
import { object, type Raw } from "../json";
import { extractUsage } from "./output-items";

export type SseEventOptions = {
  maxResponseChars: number;
  onDelta: (delta: string) => void;
  onTruncateAbort?: () => void;
  /** Protocol checks on text deltas (every delta must belong to an assistant message). */
  strict: boolean;
};

/**
State of one streamed response built up from its server-sent events: the visible text, the
output items seen so far, the terminal event and every protocol violation noticed on the way.
*/
export class SseEventAccumulator {
  private readonly items = new Map<number, Raw>();
  private readonly argumentLengths = new Map<number, number>();
  private lastTextItem: Raw | undefined;
  streamedText = "";
  observedOutputChars = 0;
  sawEvent = false;
  truncated = false;
  terminal = false;
  status = "incomplete";
  completed = false;
  usage: null | RoundTokenUsage = null;
  responseId: string | undefined;
  /** The `output` of the terminal response, which is authoritative over the streamed items. */
  finalOutput: null | Raw[] = null;
  readonly doneItems: Raw[] = [];
  readonly violations: string[] = [];

  constructor(private readonly options: SseEventOptions) {}

  /** Counts a text delta against the response limit and forwards what fits. */
  private emit(text: string): void {
    if (this.truncated) {
      return;
    }
    const { maxResponseChars, onDelta } = this.options;
    const remaining = maxResponseChars - this.observedOutputChars;
    this.observedOutputChars += Math.min(text.length, Math.max(0, remaining));
    if (text.length > remaining) {
      const fitting = text.slice(0, Math.max(0, remaining));
      this.streamedText += fitting;
      onDelta(fitting);
      this.truncate();
    } else {
      this.streamedText += text;
      onDelta(text);
    }
  }

  private parseEvent(raw: string): null | Raw {
    try {
      const parsed = object(JSON.parse(raw));
      if (parsed === null) {
        this.violations.push("invalid_event");
        return null;
      }
      return parsed;
    } catch {
      this.violations.push("invalid_event_json");
      return null;
    }
  }

  private onArgumentsDelta(index: number, delta: string): void {
    const n = (this.argumentLengths.get(index) ?? 0) + delta.length;
    this.argumentLengths.set(index, n);
    if (this.items.get(index)?.name === "set_topic" && n > MAX_METADATA_ARGUMENTS_CHARS) {
      this.truncate("metadata_too_large");
    }
  }

  private onTextDelta(evt: Raw, index: number | undefined, delta: string): void {
    const source =
      index === undefined
        ? this.items.values().find((v) => v.id === evt.item_id)
        : this.items.get(index);
    if (this.options.strict && (source?.type !== "message" || source.role !== "assistant")) {
      this.violations.push("unidentified_text");
      return;
    }
    if (isNonEmpty(this.streamedText) && source !== this.lastTextItem) {
      return;
    }
    this.lastTextItem = source;
    this.emit(delta);
  }

  private onTerminal(evt: Raw, type: string): void {
    this.terminal = true;
    const response = object(evt.response);
    this.responseId = typeof response?.id === "string" ? response.id : undefined;
    this.usage = extractUsage(response);
    this.status =
      typeof response?.status === "string" ? response.status : type.slice("response.".length);
    this.completed = type === "response.completed" && this.status === "completed";
    if (type === "response.completed" && this.status !== "completed") {
      this.violations.push("terminal_mismatch");
    }
    if (Array.isArray(response?.output)) {
      if (response.output.some((value) => object(value) === null)) {
        this.violations.push("invalid_output_item");
      }
      this.finalOutput = response.output
        .map((item) => object(item))
        .filter((v): v is Raw => v !== null);
    } else if (response?.output !== undefined) {
      this.violations.push("invalid_output");
    }
    if (!(type === "response.failed" || type === "error")) {
      return;
    }

    this.status = "failed";
    this.completed = false;
  }

  /**
  The next turn replays the final output, so the reader must have seen the same text: a missing tail is sent now, any
  other difference is a violation.
  */
  reconcile(finalText: string): void {
    // A final text that is empty where the reader saw some is a mismatch like any other.
    const isComparable = this.completed && !this.truncated;
    if (!isComparable || !isNonEmpty(this.streamedText) || finalText === this.streamedText) {
      return;
    }
    if (finalText.startsWith(this.streamedText)) {
      this.emit(finalText.slice(this.streamedText.length));
    } else {
      this.violations.push("text_mismatch");
    }
  }

  /** An `event:` line alone already shows that the model started responding. */
  onEventName(name: string): void {
    if (name.startsWith("response.")) {
      this.sawEvent = true;
    }
  }

  /** Stops reading: the response is over its size limit or malformed. */
  truncate(violation?: string): void {
    if (isNonEmpty(violation)) {
      this.violations.push(violation);
    }
    this.truncated = true;
    this.options.onTruncateAbort?.();
  }

  /** Handles the payload of one `data:` line. */
  process(raw: string): void {
    if (this.terminal || this.truncated || !isNonEmpty(raw.trim()) || raw.trim() === "[DONE]") {
      return;
    }
    const evt = this.parseEvent(raw);
    if (evt === null) {
      return;
    }
    const type = typeof evt.type === "string" ? evt.type : "";
    if (type === "error" || type.startsWith("response.")) {
      this.sawEvent = true;
    }
    const index = typeof evt.output_index === "number" ? evt.output_index : undefined;
    const item = object(evt.item);
    if (type === "response.output_item.added" && item !== null) {
      if (index !== undefined) {
        this.items.set(index, item);
      }
    } else if (
      index !== undefined &&
      type === "response.function_call_arguments.delta" &&
      typeof evt.delta === "string"
    ) {
      this.onArgumentsDelta(index, evt.delta);
    } else if (type === "response.output_text.delta" && typeof evt.delta === "string") {
      this.onTextDelta(evt, index, evt.delta);
    } else if (type === "response.output_item.done" && item !== null) {
      this.doneItems.push(item);
    } else if (
      ["response.completed", "response.incomplete", "response.failed", "error"].includes(type)
    ) {
      this.onTerminal(evt, type);
    }
  }
}
