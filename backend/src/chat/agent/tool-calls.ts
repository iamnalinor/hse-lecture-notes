import type { ChatStep, LlmTool, ServiceCallOrder } from "../../types";

import { isNonEmpty } from "../../text";
import {
  buildMetadataTools,
  matchStudentCase,
  METADATA_TOOL_NAMES,
  parseSuggestionArguments,
  parseTopicArguments,
} from "../metadata-tools";
import { didPersistRunTopic } from "../thread-repo";
import { AGENT_TOOLS } from "../tools/registry";
import { appendToolJson, appendToolOutput, type RoundContext, type ToolCall } from "./state";

export const TOOL_NAMES = new Set(AGENT_TOOLS.map((t) => t.name));

/** Every tool offered to the model in a turn: document tools and the metadata tools. */
export const turnTools = (order?: ServiceCallOrder): LlmTool[] => [
  ...AGENT_TOOLS,
  ...buildMetadataTools(order),
];

const TOOL_OUTPUT_LIMIT_ERROR = {
  error: "tool_output_limit",
  instruction:
    "Доступный объем материалов исчерпан. Ответь по уже найденному, не вызывай инструменты и не упоминай служебные лимиты. Если данных не хватает, прямо обозначь, что проверить не удалось.",
};

function preview(raw: string, field: string): string {
  try {
    const value = JSON.parse(raw) as Record<string, unknown>;
    return typeof value[field] === "string" ? value[field] : "";
  } catch {
    return "";
  }
}

/** Resolves with the tool's result, or rejects as soon as the run is aborted. */
async function waitForTool<T>(signal: AbortSignal, execute: () => Promise<T>): Promise<T> {
  signal.throwIfAborted();
  let onAbort!: () => void;
  const cancelled = new Promise<never>((_resolve, reject) => {
    onAbort = () => {
      // The abort reason is passed on unchanged, whatever it is.
      // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors -- see above
      reject(signal.reason);
    };
    signal.addEventListener("abort", onAbort, { once: true });
  });
  try {
    return await Promise.race([execute(), cancelled]);
  } finally {
    signal.removeEventListener("abort", onAbort);
  }
}

function firstPreview(args: string, keys: readonly string[]): string {
  for (const key of keys) {
    const value = preview(args, key);
    if (value !== "") {
      return value;
    }
  }
  return "";
}

/** The step shown to the student while the tool runs. */
function runningStep(call: ToolCall): ChatStep {
  if (call.name === "search_materials") {
    return { kind: "search", q: preview(call.arguments, "query"), state: "running" };
  }
  if (call.name === "sample_problems") {
    return { kind: "sample", target: "генератор вариантов", state: "running" };
  }
  return {
    kind: "read",
    target: firstPreview(call.arguments, ["id", "doc_id", "prep_id", "course"]),
    state: "running",
  };
}

/**
`set_topic` or `suggest_reply`, in any round. The topic is published at once. The last valid
suggestion of the turn wins; an invalid one leaves the previous suggestion in place, and the
suggestion is kept only when the turn ends with an answer (settle.ts).
*/
async function handleMetadataCall(c: RoundContext, call: ToolCall): Promise<void> {
  const { p, s } = c;
  try {
    if (call.name === "set_topic") {
      const title = parseTopicArguments(call.arguments);
      if (await didPersistRunTopic(p.db, p.runId, title)) {
        p.sendFrame({ type: "title", threadId: p.threadId, title });
      }
    } else {
      s.metadata = {
        suggestion: matchStudentCase(parseSuggestionArguments(call.arguments), p.questionText),
      };
    }
    appendToolJson(s, call.callId, { ok: true });
  } catch {
    appendToolJson(s, call.callId, { error: "metadata_invalid" });
  }
}

async function runExternalCall(c: RoundContext, call: ToolCall): Promise<void> {
  const { p, s } = c;
  Object.assign(s, { toolCalls: s.toolCalls + 1 });
  const index = s.steps.length;
  s.steps.push(runningStep(call));
  p.sendFrame({ type: "step", steps: [...s.steps] });
  const value = await waitForTool(
    c.signal,
    async () => await c.runner.execute(call.name, call.arguments),
  );
  if (value.step.kind === "note") {
    s.steps.splice(index, 1);
  } else {
    s.steps[index] = value.step;
  }
  p.sendFrame({ type: "step", steps: [...s.steps] });
  const output = isNonEmpty(value.output) ? value.output : JSON.stringify(TOOL_OUTPUT_LIMIT_ERROR);
  appendToolOutput(s, call.callId, output);
}

/**
Executes the calls of an answer round in order. `set_topic` is accepted once per response;
every `suggest_reply` is, so the last valid one wins. Document tools stop at the per-turn call limit.
*/
export async function handleAnswerRoundCalls(c: RoundContext, calls: ToolCall[]): Promise<void> {
  const { p, s } = c;
  const usedMetadata = new Set<string>();
  for (const call of calls) {
    if (c.signal.aborted) {
      break;
    }
    if (METADATA_TOOL_NAMES.has(call.name)) {
      if (call.name === "set_topic" && usedMetadata.has(call.name)) {
        appendToolJson(s, call.callId, { error: "duplicate_metadata" });
        continue;
      }
      usedMetadata.add(call.name);
      await handleMetadataCall(c, call);
      continue;
    }
    if (s.toolCalls >= p.policy.maxToolCalls) {
      appendToolJson(s, call.callId, {
        error: "tool_call_limit",
        instruction: "Ответь по уже найденным материалам.",
      });
      continue;
    }
    await runExternalCall(c, call);
  }
}
