import type { TrackedD1 } from "../db";
import type {
  AgentReplayEnvelope,
  LlmInputItem,
  QuotePayload,
  ReplayProvenance,
  ServicePolicy,
  TurnContextSnapshot,
} from "../types";

import { sha256Hex } from "../crypto";
import { defined } from "../defined";
import { isNonEmpty } from "../text";
import { buildSystemPrompt } from "./page-context";
import {
  type HistoryRow,
  selectContextVersionStatement,
  selectHistoryRowsStatement,
} from "./thread-repo";

export type HistoryExchange = {
  logicalMessages: number;
  items: LlmInputItem[];
};
export type HistoryWindow = {
  items: LlmInputItem[];
  logicalMessages: number;
  serializedChars: number;
  limitReached: boolean;
  trimmed: boolean;
};
export type PreparedTurnContext = {
  snapshot: TurnContextSnapshot;
  history: HistoryWindow;
  expectedMaxSeq: number;
  expectedContextRevision: number;
  provenance: ReplayProvenance;
};
type Limits = Pick<ServicePolicy, "maxHistoryChars">;
/**
Rows read for the history. The window is bounded by its size alone (owner, 30.11.2026: no limit on
the number of messages); this only caps the query. Size runs out long before: every past question
carries its page context.
*/
const MAX_HISTORY_ROWS = 200;
export type ReplayRoute = Pick<ReplayProvenance, "effort" | "model" | "provider">;
const PROMPT_VERSION = "chat-v8";
export class ContextSizeError extends Error {
  constructor() {
    super("context_too_large");
  }
}
const message = (role: "assistant" | "developer" | "user", text: string): LlmInputItem => ({
  type: "message",
  role,
  content: [{ type: role === "assistant" ? "output_text" : "input_text", text }],
});
export const snapshotItems = (s: TurnContextSnapshot): LlmInputItem[] => [
  ...s.contextItems,
  s.userItem,
  ...(s.retrievalItems ?? []),
];

export function selectHistoryWindow(
  exchanges: HistoryExchange[],
  current: TurnContextSnapshot,
  limits: Limits,
): HistoryWindow {
  const tail = snapshotItems(current);
  if (JSON.stringify(tail).length > limits.maxHistoryChars) {
    throw new ContextSizeError();
  }
  const totalMessages = 1 + exchanges.reduce((n, e) => n + e.logicalMessages, 0);
  const totalChars = JSON.stringify([...exchanges.flatMap((e) => e.items), ...tail]).length;
  const chosen = [...exchanges];
  let logicalMessages = totalMessages;
  let items = [...chosen.flatMap((e) => e.items), ...tail];
  while (chosen.length > 0 && JSON.stringify(items).length > limits.maxHistoryChars) {
    logicalMessages -= defined(chosen.shift()).logicalMessages;
    items = [...chosen.flatMap((e) => e.items), ...tail];
  }
  return {
    items,
    logicalMessages,
    serializedChars: JSON.stringify(items).length,
    limitReached: totalChars >= limits.maxHistoryChars,
    trimmed: chosen.length !== exchanges.length,
  };
}

/**
D1 rejects a row above 2,000,000 bytes. The replay envelope shares its row with the
visible answer, steps and prompt snapshot, so it gets half of that limit.
*/
export const MAX_REPLAY_ENVELOPE_BYTES = 1_000_000;

/**
Serializes the model-side continuation for storage. Returns null when it does not
fit the byte cap: the next turn then replays the visible text instead.
*/
export function encodeEnvelope(envelope: AgentReplayEnvelope): null | string {
  const json = JSON.stringify(envelope);
  // Counted in UTF-8 bytes: Cyrillic is two bytes per character, so string length lies.
  return new TextEncoder().encode(json).length <= MAX_REPLAY_ENVELOPE_BYTES ? json : null;
}

function decodeSnapshot(raw: null | string): null | TurnContextSnapshot {
  try {
    const s = JSON.parse(raw ?? "null") as null | TurnContextSnapshot;
    // Stored JSON may lack the item whatever the type says.
    const userItem = (s as null | Partial<TurnContextSnapshot>)?.userItem;
    if (
      s?.version !== 1 ||
      !Array.isArray(s.contextItems) ||
      (s.retrievalItems !== undefined && !Array.isArray(s.retrievalItems)) ||
      userItem?.type !== "message" ||
      userItem.role !== "user"
    ) {
      return null;
    }
    // The original snapshot format included a conversation-derived title in
    // the first line of developer context. Remove it on replay and retry.
    const first = s.contextItems[0];
    const part = first?.type === "message" && first.role === "developer" ? first.content[0] : null;
    if (part?.text.startsWith("{") === true) {
      const newline = part.text.indexOf("\n");
      if (newline !== -1) {
        const state = JSON.parse(part.text.slice(0, newline)) as Record<string, unknown>;
        if (Object.hasOwn(state, "title")) {
          delete state.title;
          part.text = JSON.stringify(state) + part.text.slice(newline);
        }
      }
    }
    return s;
  } catch {
    return null;
  }
}
/** Stored JSON is checked by type name: these items need no pairing. */
const REPLAYABLE_PLAIN_ITEMS = new Set<string>(["message", "reasoning"]);

function decodeEnvelope(raw: null | string): AgentReplayEnvelope | null {
  try {
    const e = JSON.parse(raw ?? "null") as AgentReplayEnvelope | null;
    if (
      e?.version !== 1 ||
      !e.complete ||
      (e.provenance ?? null) === null ||
      !Array.isArray(e.items)
    ) {
      return null;
    }
    const pending = new Set<string>();
    for (const item of e.items) {
      if (item.type === "function_call") {
        if (!isNonEmpty(item.call_id) || pending.has(item.call_id)) {
          return null;
        }
        pending.add(item.call_id);
      } else if (item.type === "function_call_output") {
        if (!pending.delete(item.call_id)) {
          return null;
        }
      } else if (!REPLAYABLE_PLAIN_ITEMS.has(item.type)) {
        return null;
      }
    }
    return pending.size > 0 ? null : e;
  } catch {
    return null;
  }
}
function userText(text: string, quote: null | QuotePayload): string {
  return quote === null
    ? text
    : `Цитата (${quote.label}):\n${quote.tex}\n\nВопрос студента:\n${text}`;
}
export function decodeStoredQuote(raw: null | string): null | QuotePayload {
  try {
    const quote = JSON.parse(raw ?? "null") as null | QuotePayload;
    return typeof quote?.tex === "string" && typeof quote.label === "string" ? quote : null;
  } catch {
    return null;
  }
}

function legacySnapshot(row: HistoryRow): TurnContextSnapshot {
  const quote = decodeStoredQuote(row.quote_json);
  return {
    version: 1,
    contextItems: [],
    userItem: message(
      "user",
      `Страница на момент вопроса: /${[row.course, row.doc_id].filter(Boolean).join("/")}\nВремя вопроса: ${new Date(row.created_at).toISOString()}\n\n${userText(row.content_tex, quote)}`,
    ),
    currentDocOrder: 0,
  };
}

export async function prepareTurnContext(
  db: TrackedD1,
  args: {
    threadId: null | string;
    retryAssistantMessageId?: null | string;
    course: string;
    docId: string;
    questionText: string;
    quote: null | QuotePayload;
    createdAt: number;
    generatedTitle: null | string;
    route: ReplayRoute;
    limits: Limits;
  },
): Promise<PreparedTurnContext> {
  const threadId = args.threadId ?? "";
  const [threadRes, rowsRes] = await db.batch([
    selectContextVersionStatement(db, threadId),
    selectHistoryRowsStatement(db, {
      threadId,
      maxEnvelopeChars: args.limits.maxHistoryChars,
      limit: MAX_HISTORY_ROWS,
    }),
  ]);
  const thread = threadRes?.results[0];
  const rows = (rowsRes?.results ?? []) as unknown as HistoryRow[];
  let retryUser: HistoryRow | undefined;
  if (isNonEmpty(args.retryAssistantMessageId)) {
    const assistant = rows.find((r) => r.id === args.retryAssistantMessageId);
    retryUser = rows.find((r) => r.role === "user" && r.seq === (assistant?.seq ?? 0) - 1);
  }
  let snapshot =
    retryUser === undefined
      ? null
      : (decodeSnapshot(retryUser.prompt_context_json) ?? legacySnapshot(retryUser));
  if (snapshot === null) {
    const context = await buildSystemPrompt(db, args.course, args.docId);
    const state = {
      page: `/${[args.course, args.docId].filter(Boolean).join("/")}`,
      question_time: new Date(args.createdAt).toISOString(),
      title_required: !isNonEmpty(args.generatedTitle),
    };
    snapshot = {
      version: 1,
      contextItems: [message("developer", `${JSON.stringify(state)}\n${context.context}`)],
      userItem: message("user", userText(args.questionText, args.quote)),
      currentDocOrder: context.currentDocOrder,
    };
    if (isNonEmpty(context.outline)) {
      snapshot.contextItems.push(message("developer", context.outline));
    }
    if (
      JSON.stringify(snapshotItems(snapshot)).length > args.limits.maxHistoryChars &&
      snapshot.contextItems.length > 1
    ) {
      snapshot.contextItems.pop();
    }
  }
  const chronological = rows
    .filter((r) => retryUser === undefined || r.seq < retryUser.seq)
    .toReversed();
  const pairs: { user: HistoryRow; assistant: HistoryRow; userItems: LlmInputItem[] }[] = [];
  for (let i = 0; i < chronological.length - 1; i++) {
    const user = defined(chronological[i]);
    const assistant = defined(chronological[i + 1]);
    if (
      user.role !== "user" ||
      assistant.role !== "assistant" ||
      assistant.seq !== user.seq + 1 ||
      assistant.status === "running"
    ) {
      continue;
    }
    i++;
    // With a refused question in its context the model keeps refusing the ones after it.
    if (assistant.is_refused === 1) {
      continue;
    }
    pairs.push({
      user,
      assistant,
      userItems: snapshotItems(decodeSnapshot(user.prompt_context_json) ?? legacySnapshot(user)),
    });
  }
  // Hashing and serializing every exchange costs the square of the thread length, so drop
  // up front the exchanges that cannot fit in any window. The size is a lower bound for both
  // representations: the replayed items and the visible fallback each carry the answer text.
  let budget = args.limits.maxHistoryChars - JSON.stringify(snapshotItems(snapshot)).length;
  let firstFitting = pairs.length;
  while (firstFitting > 0) {
    const pair = defined(pairs[firstFitting - 1]);
    budget -= JSON.stringify(pair.userItems).length + pair.assistant.content_tex.length;
    if (budget < 0) {
      break;
    }
    firstFitting--;
  }
  const fitting = pairs.slice(firstFitting);
  // Build compatibility from the exact prefix before each exchange. A shifted suffix
  // invalidates an old hash and falls back the entire exchange, never a lone item.
  async function build(picked: typeof pairs): Promise<HistoryExchange[]> {
    const exchanges: HistoryExchange[] = [];
    const prefix: LlmInputItem[] = [];
    for (const { assistant, userItems } of picked) {
      const envelope =
        assistant.status === "done" ? decodeEnvelope(assistant.agent_items_json) : null;
      const p = envelope?.provenance;
      const isCompatible =
        p?.provider === args.route.provider &&
        p.model === args.route.model &&
        p.effort === args.route.effort &&
        p.promptVersion === PROMPT_VERSION &&
        p.toolsVersion === "tools-v4" &&
        p.inputPrefixHash === (await sha256Hex(JSON.stringify([...prefix, ...userItems])));
      const outputs =
        isCompatible && envelope !== null
          ? envelope.items
          : [message("assistant", assistant.content_tex)];
      const items = [...userItems, ...outputs];
      exchanges.push({ logicalMessages: 2, items });
      prefix.push(...items);
    }
    return exchanges;
  }
  // Unloaded envelopes use the same whole visible exchange fallback as incompatible
  // or incomplete replay. Apply the window only after choosing that representation.
  let picked = fitting;
  let exchanges = await build(picked);
  let history = selectHistoryWindow(exchanges, snapshot, args.limits);
  const isLimitReached = history.limitReached || fitting.length !== pairs.length;
  // Dropping an earlier exchange changes opaque compatibility for the remaining ones.
  while (history.trimmed && picked.length > 0) {
    const removed =
      (exchanges.reduce((n, e) => n + e.logicalMessages, 1) - history.logicalMessages) / 2;
    picked = picked.slice(Math.max(1, removed));
    exchanges = await build(picked);
    history = selectHistoryWindow(exchanges, snapshot, args.limits);
  }
  const hasOlder = Number(thread?.max_seq ?? 0) > rows.length;
  history.limitReached ||= isLimitReached || hasOlder;
  history.trimmed ||= picked.length !== pairs.length || hasOlder;
  const provenance: ReplayProvenance = {
    ...args.route,
    promptVersion: PROMPT_VERSION,
    toolsVersion: "tools-v4",
    inputPrefixHash: await sha256Hex(JSON.stringify(history.items)),
  };
  return {
    snapshot,
    history,
    expectedMaxSeq: Number(thread?.max_seq ?? 0),
    expectedContextRevision: Number(thread?.context_revision ?? 0),
    provenance,
  };
}
