import { sha256Hex } from "../crypto";
import { logEvent } from "../logger";
import type { CodexInputItem, QuotePayload } from "../types";
import type { PreparedTurnContext } from "./history";
import { savePromptContextStatement } from "./thread-repo";
import type { AgentLoopParams, TurnState } from "./agent/state";
import type { AgentToolRunner } from "./tools";

/** A question shorter than this says too little to search by (often a reply: «да», «спасибо»). */
const MIN_QUERY_CHARS = 8;
/** The query stays a query: the search reads its first words, a long question adds noise. */
const MAX_QUERY_CHARS = 300;

/** The question, with the quote's text in front when the question alone is short («а это почему?»). */
export function autoSearchQuery(question: string, quote: QuotePayload | null): string {
  const text = question.trim().replaceAll(/\s+/g, " ");
  const withQuote =
    quote && text.length < 60 ? `${quote.tex.trim().replaceAll(/\s+/g, " ")} ${text}` : text;
  const chars = Array.from(withQuote);
  return chars.length > MAX_QUERY_CHARS ? chars.slice(0, MAX_QUERY_CHARS).join("") : withQuote;
}

/** The refs of the hits, to tell later whether the answer cited any of them. */
function refsOf(output: string): string[] {
  try {
    const parsed = JSON.parse(output) as { results?: { ref?: unknown }[] };
    return (parsed.results ?? []).flatMap((r) => (typeof r.ref === "string" ? [r.ref] : []));
  } catch {
    return [];
  }
}

/**
 * The search as the system's own input, not the student's: `SYSTEM_PROMPT` names the tag and says how far to trust it.
 * Placed after the question, so it reads as the answer to it.
 */
function retrievalItem(query: string, output: string): CodexInputItem {
  return {
    type: "message",
    role: "developer",
    content: [
      {
        type: "input_text",
        text: `<auto_search query=${JSON.stringify(query)}>\n${output}\n</auto_search>`,
      },
    ],
  };
}

/**
 * Searches the materials with the question before the first round (owner, 30.11.2026: the result goes into the context
 * as text, not as a made-up tool call). The item becomes part of the question's snapshot, stored again here, so the
 * thread replays it byte for byte. Returns the refs found; empty when nothing was added.
 */
export async function insertAutoSearch(
  p: AgentLoopParams,
  s: TurnState,
  prepared: PreparedTurnContext,
  runner: AgentToolRunner,
): Promise<string[]> {
  const { snapshot } = prepared;
  if (p.policy.autoSearch !== true || snapshot.retrievalItems !== undefined || !p.userMessageId) {
    return [];
  }
  const query = autoSearchQuery(p.questionText, p.quote);
  if (Array.from(query).length < MIN_QUERY_CHARS) return [];
  try {
    const result = await runner.execute("search_materials", JSON.stringify({ query }));
    const refs = refsOf(result.output);
    logEvent("info", "auto_search", { runId: p.runId, hits: refs.length, chars: result.output.length });
    if (refs.length === 0) return [];
    const item = retrievalItem(query, result.output);
    snapshot.retrievalItems = [item];
    s.input.push(item);
    prepared.provenance.inputPrefixHash = await sha256Hex(JSON.stringify(s.input));
    s.steps.push(result.step);
    p.sendFrame({ type: "step", steps: [...s.steps] });
    await savePromptContextStatement(p.db, {
      userMessageId: p.userMessageId,
      snapshotJson: JSON.stringify(snapshot),
      runId: p.runId,
    }).run();
    return refs;
  } catch (error) {
    if (p.signal.aborted) throw error;
    // The model can still search itself: the turn goes on without the head start.
    logEvent("warn", "auto_search_failed", { runId: p.runId, error: String(error) });
    return [];
  }
}

/** Whether the head start was used: did the model search again, did the answer link a hit. */
export function logAutoSearchOutcome(p: AgentLoopParams, s: TurnState, refs: readonly string[]): void {
  if (refs.length === 0) return;
  logEvent("info", "auto_search_outcome", {
    runId: p.runId,
    modelSearches: s.steps.filter((step) => step.kind === "search").length - 1,
    cited: refs.some((ref) => s.text.includes(ref)),
  });
}
