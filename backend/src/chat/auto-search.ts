import type { LlmInputItem, QuotePayload } from "../types";
import type { AgentLoopParams, TurnState } from "./agent/state";
import type { PreparedTurnContext } from "./history";
import type { AgentToolRunner } from "./tools/runner";

import { sha256Hex } from "../crypto";
import { logEvent } from "../logger";
import { orAborted } from "../promises";
import { codePoints, isNonEmpty } from "../text";
import { savePromptContextStatement } from "./thread-repo";

/** A question shorter than this says too little to search by (often a reply: «да», «спасибо»). */
const MIN_QUERY_CHARS = 8;
/** The query stays a query: the search reads its first words, a long question adds noise. */
const MAX_QUERY_CHARS = 300;

const cut = (text: string, max: number): string =>
  codePoints(text).slice(0, Math.max(0, max)).join("");

/**
The question, with the quote's text in front when the question alone is short («а это почему?»).
A long quote is cut to leave the question whole.
*/
export function autoSearchQuery(question: string, quote: null | QuotePayload): string {
  const text = cut(question.trim().replaceAll(/\s+/g, " "), MAX_QUERY_CHARS);
  if (quote === null || text.length >= 60) {
    return text;
  }
  const room = MAX_QUERY_CHARS - codePoints(text).length - 1;
  const quoted = cut(quote.tex.trim().replaceAll(/\s+/g, " "), room);
  return quoted === "" ? text : `${quoted} ${text}`;
}

/** Where the hits lead (block refs and preparation pages), to tell later whether the answer cited any of them. */
function refsOf(output: string): string[] {
  try {
    const parsed = JSON.parse(output) as {
      results?: { ref?: unknown }[];
      documents?: { url?: unknown }[];
    };
    return [
      ...(parsed.results ?? []).map((r) => r.ref),
      ...(parsed.documents ?? []).map((d) => d.url),
    ].filter((ref): ref is string => typeof ref === "string" && ref !== "");
  } catch {
    return [];
  }
}

/**
The query is the student's text inside the tag the prompt tells the model to trust: `<` and `>` are escaped, so it
cannot close the tag or open another. The JSON string stays valid and reads the same.
*/
const tagValue = (query: string): string =>
  JSON.stringify(query).replaceAll("<", "\\u003c").replaceAll(">", "\\u003e");

/**
The search as the system's own input, not the student's: `SYSTEM_PROMPT` names the tag and says how far to trust it.
Placed after the question, so it reads as the answer to it.
*/
function retrievalItem(query: string, output: string): LlmInputItem {
  return {
    type: "message",
    role: "developer",
    content: [
      {
        type: "input_text",
        text: `<auto_search query=${tagValue(query)}>\n${output}\n</auto_search>`,
      },
    ],
  };
}

function canAutoSearch(p: AgentLoopParams, s: TurnState): boolean {
  return p.policy.autoSearch === true && s.toolCalls < p.policy.maxToolCalls;
}

/**
Searches the materials with the question before the first round (owner, 30.11.2026: the result goes into the context
as text, not as a made-up tool call). The item becomes part of the question's snapshot, stored again here, so the
thread replays it byte for byte. Returns the refs found; empty when nothing was added.
*/
export async function insertAutoSearch(
  p: AgentLoopParams,
  s: TurnState,
  prepared: PreparedTurnContext,
  { runner, signal }: { runner: AgentToolRunner; signal: AbortSignal },
): Promise<string[]> {
  const { snapshot } = prepared;
  if (
    !canAutoSearch(p, s) ||
    snapshot.retrievalItems !== undefined ||
    !isNonEmpty(p.userMessageId)
  ) {
    return [];
  }
  const query = autoSearchQuery(p.questionText, p.quote);
  if (codePoints(query).length < MIN_QUERY_CHARS) {
    return [];
  }
  try {
    const result = await orAborted(
      signal,
      async () => await runner.execute("search_materials", JSON.stringify({ query })),
    );
    const refs = refsOf(result.output);
    logEvent("info", "auto_search", {
      runId: p.runId,
      hits: refs.length,
      chars: result.output.length,
    });
    if (refs.length === 0) {
      return [];
    }
    const item = retrievalItem(query, result.output);
    const stored = { ...snapshot, retrievalItems: [item] };
    // The window was chosen without the item, so check the whole input again. This also bounds the stored
    // question: a retry replays it whole, and one over the history limit could not be asked again.
    if (JSON.stringify([...s.input, item]).length > p.policy.maxHistoryChars) {
      logEvent("info", "auto_search_skipped", { runId: p.runId, reason: "history_limit" });
      return [];
    }
    // Stored first: the model sees only what the next turn replays.
    const save = savePromptContextStatement(p.db, {
      userMessageId: p.userMessageId,
      snapshotJson: JSON.stringify(stored),
      runId: p.runId,
    });
    const saved = await orAborted(signal, async () => await p.db.run(save));
    if (saved.meta.changes !== 1) {
      Object.assign(s, { canContinue: false });
      logEvent("warn", "auto_search_skipped", { runId: p.runId, reason: "not_stored" });
      return [];
    }
    Object.assign(s, { toolCalls: s.toolCalls + 1 });
    snapshot.retrievalItems = stored.retrievalItems;
    s.input.push(item);
    Object.assign(prepared.provenance, {
      inputPrefixHash: await sha256Hex(JSON.stringify(s.input)),
    });
    s.steps.push(result.step);
    p.sendFrame({ type: "step", steps: [...s.steps] });
    return refs;
  } catch (error) {
    if (signal.aborted) {
      throw error;
    }
    // The model can still search itself: the turn goes on without the head start.
    logEvent("warn", "auto_search_failed", { runId: p.runId, error: String(error) });
    return [];
  }
}

/** Whether the head start was used: did the model search again, did the answer link a hit. */
export function logAutoSearchOutcome(
  p: AgentLoopParams,
  s: TurnState,
  refs: readonly string[],
): void {
  if (refs.length === 0) {
    return;
  }
  logEvent("info", "auto_search_outcome", {
    runId: p.runId,
    modelSearches: s.steps.filter((step) => step.kind === "search").length - 1,
    cited: refs.some((ref) => s.text.includes(ref)),
  });
}
