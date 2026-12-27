import type { TrackedD1 } from "../db";
import type { MessageStatus } from "../types";

import { RUN_ADMITTED, type SqlGuard } from "../admission-sql";
import { isNonEmpty } from "../text";
import { firstQuestionSql } from "./thread-title";

/**
SQL for the writes that the run lifecycle makes to `chat_threads` and `chat_messages`:
admission (create or touch the thread, add the question and the placeholder answer, retry),
finalization, and publishing the model topic; plus the reads behind `GET /v1/thread` and the
prompt history, and the move of guest threads to an account at sign-in.

Statements that take a `RUN_ADMITTED`-style guard are conditional on the run row existing, so a
refused admission leaves no thread or message behind.
*/

export type ThreadRow = {
  id: string;
  generated_title: null | string;
  first_question: null | string;
  context_limited: number;
  context_revision: number;
  browser_id: null | string;
  telegram_id: null | number;
};

export type RetryTargetRow = {
  id: string;
  seq: number;
  user_id: string;
  course: string;
  doc_id: string;
  content_tex: string;
  quote_json: null | string;
  created_at: number;
};

// ---------------------------------------------------------------------------
// Reads for admission
// ---------------------------------------------------------------------------

export function selectThreadStatement(db: TrackedD1, threadId: string): D1PreparedStatement {
  return db
    .prepare(
      `SELECT id, generated_title, ${firstQuestionSql} AS first_question, context_limited, context_revision, browser_id, telegram_id FROM chat_threads WHERE id = ?`,
    )
    .bind(threadId);
}

export function selectMaxSeqStatement(db: TrackedD1, threadId: string): D1PreparedStatement {
  return db
    .prepare("SELECT COALESCE(MAX(seq), 0) AS max_seq FROM chat_messages WHERE thread_id = ?")
    .bind(threadId);
}

export async function readThread(db: TrackedD1, threadId: string): Promise<null | ThreadRow> {
  return await db.first<ThreadRow>(selectThreadStatement(db, threadId));
}

/** A thread belongs to the guest browser that created it, or to the signed-in account. */
export function isThreadOwnedBy(
  thread: null | ThreadRow | undefined,
  owner: { isGuest: boolean; browserId: string; telegramId: null | number },
): thread is ThreadRow {
  return (
    thread !== null &&
    thread !== undefined &&
    (owner.isGuest
      ? thread.browser_id === owner.browserId && thread.telegram_id === null
      : thread.telegram_id === owner.telegramId)
  );
}

/** The user message and its answer, found by the answer's id; only the latest exchange qualifies. */
export async function readRetryTarget(
  db: TrackedD1,
  threadId: string,
  assistantMessageId: string,
): Promise<null | RetryTargetRow> {
  return await db.first<RetryTargetRow>(
    db
      .prepare(`SELECT assistant.id, assistant.seq, user.id AS user_id, user.created_at,
          user.course, user.doc_id, user.content_tex, user.quote_json
        FROM chat_messages AS assistant JOIN chat_messages AS user
          ON user.thread_id = assistant.thread_id AND user.seq = assistant.seq - 1 AND user.role = 'user'
        WHERE assistant.thread_id = ? AND assistant.id = ? AND assistant.role = 'assistant'`)
      .bind(threadId, assistantMessageId),
  );
}

/**
The text of a finished assistant message (done, stopped or incomplete) in a thread owned by the
given identity: a signed-in account by Telegram id, a guest by browser id.
*/
export async function readOwnedFinishedAssistantText(
  db: TrackedD1,
  messageId: string,
  threadId: string,
  owner: { browserId: string } | { telegramId: number },
): Promise<null | { content_tex: string }> {
  const isByAccount = "telegramId" in owner;
  return await db.first<{ content_tex: string }>(
    db
      .prepare(`SELECT m.content_tex FROM chat_messages m JOIN chat_threads t ON t.id = m.thread_id
      WHERE m.id = ? AND t.id = ? AND m.role = 'assistant' AND m.status IN ('done','stopped','incomplete')
      AND ${isByAccount ? "t.telegram_id = ?" : "t.telegram_id IS NULL AND t.browser_id = ?"}`)
      .bind(messageId, threadId, isByAccount ? owner.telegramId : owner.browserId),
  );
}

// ---------------------------------------------------------------------------
// Reads for the prompt history
// ---------------------------------------------------------------------------

export type HistoryRow = {
  id: string;
  seq: number;
  role: string;
  status: string;
  content_tex: string;
  quote_json: null | string;
  prompt_context_json: null | string;
  agent_items_json: null | string;
  created_at: number;
  course: string;
  doc_id: string;
  /** The model refused to answer (1 or 0); a later answer to the same question clears it. */
  is_refused: number;
};

export function selectContextVersionStatement(
  db: TrackedD1,
  threadId: string,
): D1PreparedStatement {
  return db
    .prepare(
      "SELECT context_revision, (SELECT COALESCE(MAX(seq),0) FROM chat_messages WHERE thread_id = ?) AS max_seq FROM chat_threads WHERE id = ?",
    )
    .bind(threadId, threadId);
}

/** The newest rows first. A replay envelope longer than `maxEnvelopeChars` is not loaded. */
export function selectHistoryRowsStatement(
  db: TrackedD1,
  args: { threadId: string; maxEnvelopeChars: number; limit: number; beforeSeq?: number },
): D1PreparedStatement {
  return db
    .prepare(`SELECT id,seq,role,status,content_tex,quote_json,prompt_context_json,
      CASE WHEN length(agent_items_json) <= ? THEN agent_items_json ELSE NULL END AS agent_items_json,
      created_at,course,doc_id,
      status <> 'done' AND id IN (SELECT assistant_message_id FROM usage_runs
        WHERE thread_id = ? AND error_code = 'upstream_refusal') AS is_refused FROM chat_messages
      WHERE thread_id = ? AND seq < ? ORDER BY seq DESC LIMIT ?`)
    .bind(
      args.maxEnvelopeChars,
      args.threadId,
      args.threadId,
      args.beforeSeq ?? Number.MAX_SAFE_INTEGER,
      args.limit,
    );
}

// ---------------------------------------------------------------------------
// Reads for `GET /v1/thread` (never `agent_items_json`)
// ---------------------------------------------------------------------------

/** A signed-in account by Telegram id, a guest by browser id. */
export type ThreadOwner = { browserId: string } | { telegramId: number };

function ownedBy(owner: ThreadOwner): { sql: string; binding: number | string } {
  return "telegramId" in owner
    ? { sql: "telegram_id = ?", binding: owner.telegramId }
    : { sql: "browser_id = ? AND telegram_id IS NULL", binding: owner.browserId };
}

export type ThreadListRow = {
  id: string;
  first_question: null | string;
  generated_title: null | string;
  context_limited: number;
  updated_at: number;
};

export async function listOwnedThreads(
  db: TrackedD1,
  owner: ThreadOwner,
  page: { beforeUpdatedAt: null | number; beforeId: null | string; limit: number },
): Promise<D1Result<ThreadListRow>> {
  const { sql, binding } = ownedBy(owner);
  const { beforeUpdatedAt, beforeId } = page;
  let cursor = "";
  let bounds: (number | string)[] = [];
  if (beforeUpdatedAt !== null && isNonEmpty(beforeId)) {
    cursor = "AND (updated_at, id) < (?, ?)";
    bounds = [beforeUpdatedAt, beforeId];
  } else if (beforeUpdatedAt !== null) {
    cursor = "AND updated_at < ?";
    bounds = [beforeUpdatedAt];
  }
  return await db.all<ThreadListRow>(
    db
      .prepare(`SELECT id, ${firstQuestionSql} AS first_question, generated_title, context_limited, updated_at FROM chat_threads
                WHERE ${sql} ${cursor} ORDER BY updated_at DESC, id DESC LIMIT ?`)
      .bind(binding, ...bounds, page.limit),
  );
}

export function selectOwnedThreadStatement(
  db: TrackedD1,
  threadId: string,
  owner: ThreadOwner,
): D1PreparedStatement {
  const { sql, binding } = ownedBy(owner);
  return db
    .prepare(`SELECT id, ${firstQuestionSql} AS first_question, generated_title, context_limited, created_at, updated_at
                  FROM chat_threads WHERE id = ? AND ${sql}`)
    .bind(threadId, binding);
}

export function selectOwnedThreadMessagesStatement(
  db: TrackedD1,
  threadId: string,
  owner: ThreadOwner,
  page: { beforeSeq: null | number },
): D1PreparedStatement {
  const { sql, binding } = ownedBy(owner);
  const { beforeSeq } = page;
  return db
    .prepare(
      `SELECT id, seq, role, status, course, doc_id, content_tex, quote_json, steps_json, suggestion, error_message, run_id, created_at, updated_at,
                  (SELECT client_request_id FROM usage_runs
                   WHERE id = chat_messages.run_id AND thread_id = chat_messages.thread_id
                     AND user_message_id = chat_messages.id) AS client_request_id
           FROM chat_messages
           WHERE thread_id = (SELECT id FROM chat_threads WHERE id = ? AND ${sql})
             ${beforeSeq === null ? "" : "AND seq < ?"}
           ORDER BY seq DESC
           LIMIT 51`,
    )
    .bind(threadId, binding, ...(beforeSeq === null ? [] : [beforeSeq]));
}

// ---------------------------------------------------------------------------
// Sign-in
// ---------------------------------------------------------------------------

export function claimGuestThreadsStatement(
  db: TrackedD1,
  args: { telegramId: number; browserId: string; nowMs: number },
): D1PreparedStatement {
  return db
    .prepare(
      `UPDATE chat_threads
         SET telegram_id = ?, browser_id = NULL, updated_at = ?
         WHERE browser_id = ? AND telegram_id IS NULL`,
    )
    .bind(args.telegramId, args.nowMs, args.browserId);
}

// ---------------------------------------------------------------------------
// Admission guards (parts of the run insert, see quotas/usage-repo.ts)
// ---------------------------------------------------------------------------

/** The caller owns the thread. A new thread needs no check. */
export function threadOwnerGuard(
  isCreatingThread: boolean,
  isGuest: boolean,
  threadId: string,
  browserId: string,
  telegramId: null | number,
): SqlGuard {
  if (isCreatingThread) {
    return { sql: "1", bindings: [] };
  }
  return {
    sql: `EXISTS (
    SELECT 1 FROM chat_threads WHERE id = ?
      AND ${isGuest ? "telegram_id IS NULL AND browser_id = ?" : "telegram_id = ?"})`,
    bindings: [threadId, isGuest ? browserId : telegramId],
  };
}

/** The thread has the history revision and last message the prompt context was built from. */
export function threadContextGuard(
  isCreatingThread: boolean,
  threadId: string,
  expectedContextRevision: number,
  expectedMaxSeq: number,
): SqlGuard {
  if (isCreatingThread) {
    return { sql: "1", bindings: [] };
  }
  return {
    sql: `EXISTS (SELECT 1 FROM chat_threads WHERE id = ? AND context_revision = ?
    AND ? = (SELECT COALESCE(MAX(seq),0) FROM chat_messages WHERE thread_id = ?))`,
    bindings: [threadId, expectedContextRevision, expectedMaxSeq, threadId],
  };
}

// ---------------------------------------------------------------------------
// Admission writes
// ---------------------------------------------------------------------------

export function createThreadStatement(
  db: TrackedD1,
  args: {
    threadId: string;
    browserId: null | string;
    telegramId: null | number;
    nowMs: number;
    contextLimited: boolean;
    runId: string;
  },
): D1PreparedStatement {
  return db
    .prepare(
      `INSERT INTO chat_threads (id, title, browser_id, telegram_id, created_at, updated_at, context_limited, context_revision)
           SELECT ?, '', ?, ?, ?, ?, ?, 1 WHERE ${RUN_ADMITTED}`,
    )
    .bind(
      args.threadId,
      args.browserId,
      args.telegramId,
      args.nowMs,
      args.nowMs,
      args.contextLimited ? 1 : 0,
      args.runId,
    );
}

export function touchThreadForRunStatement(
  db: TrackedD1,
  args: { threadId: string; nowMs: number; contextLimited: boolean; runId: string },
): D1PreparedStatement {
  return db
    .prepare(
      `UPDATE chat_threads SET updated_at = ?, context_revision = context_revision + 1, context_limited = MAX(context_limited, ?) WHERE id = ? AND ${RUN_ADMITTED}`,
    )
    .bind(args.nowMs, args.contextLimited ? 1 : 0, args.threadId, args.runId);
}

/** Retry: the same answer row starts over under the new run. */
export function resetAssistantForRetryStatement(
  db: TrackedD1,
  args: { runId: string; nowMs: number; assistantMessageId: string },
): D1PreparedStatement {
  return db
    .prepare(
      `UPDATE chat_messages
           SET status = 'running', content_tex = '', steps_json = NULL, agent_items_json = NULL, suggestion = NULL, error_message = NULL, run_id = ?, updated_at = ?
           WHERE id = ? AND ${RUN_ADMITTED}`,
    )
    .bind(args.runId, args.nowMs, args.assistantMessageId, args.runId);
}

export function insertUserMessageStatement(
  db: TrackedD1,
  args: {
    messageId: string;
    threadId: string;
    course: string;
    docId: string;
    seq: number;
    contentTex: string;
    quoteJson: null | string;
    runId: string;
    nowMs: number;
  },
): D1PreparedStatement {
  return db
    .prepare(
      `INSERT INTO chat_messages (id, thread_id, course, doc_id, seq, role, status, content_tex, quote_json, run_id, created_at, updated_at)
           SELECT ?, ?, ?, ?, ?, 'user', 'done', ?, ?, ?, ?, ? WHERE ${RUN_ADMITTED}`,
    )
    .bind(
      args.messageId,
      args.threadId,
      args.course,
      args.docId,
      args.seq,
      args.contentTex,
      args.quoteJson,
      args.runId,
      args.nowMs,
      args.nowMs,
      args.runId,
    );
}

export function insertAssistantPlaceholderStatement(
  db: TrackedD1,
  args: {
    messageId: string;
    threadId: string;
    course: string;
    docId: string;
    seq: number;
    runId: string;
    nowMs: number;
  },
): D1PreparedStatement {
  return db
    .prepare(
      `INSERT INTO chat_messages (id, thread_id, course, doc_id, seq, role, status, content_tex, run_id, created_at, updated_at)
           SELECT ?, ?, ?, ?, ?, 'assistant', 'running', '', ?, ?, ? WHERE ${RUN_ADMITTED}`,
    )
    .bind(
      args.messageId,
      args.threadId,
      args.course,
      args.docId,
      args.seq,
      args.runId,
      args.nowMs,
      args.nowMs,
      args.runId,
    );
}

/** Only a run that is still going may change what its question replays. */
export function savePromptContextStatement(
  db: TrackedD1,
  args: { userMessageId: string; snapshotJson: string; runId: string },
): D1PreparedStatement {
  return db
    .prepare(`UPDATE chat_messages SET prompt_context_json = ? WHERE id = ?
      AND EXISTS (SELECT 1 FROM usage_runs WHERE id = ? AND status = 'running')`)
    .bind(args.snapshotJson, args.userMessageId, args.runId);
}

// ---------------------------------------------------------------------------
// Finalization (both statements read the still-running run row, see quotas/finalize.ts)
// ---------------------------------------------------------------------------

export function finishAssistantMessageStatement(
  db: TrackedD1,
  running: { condition: string; bindings: (number | string)[] },
  args: {
    status: MessageStatus;
    contentTex: null | string;
    stepsJson: null | string;
    agentItemsJson: null | string;
    suggestion: null | string;
    errorMessage: null | string;
    nowMs: number;
  },
): D1PreparedStatement {
  return db
    .prepare(`UPDATE chat_messages SET status = ?, content_tex = COALESCE(?, content_tex),
      steps_json = COALESCE(?, steps_json), agent_items_json = COALESCE(?, agent_items_json),
      suggestion = ?, error_message = ?, updated_at = ? WHERE id = (SELECT assistant_message_id FROM usage_runs WHERE ${running.condition})`)
    .bind(
      args.status,
      args.contentTex,
      args.stepsJson,
      args.agentItemsJson,
      args.suggestion,
      args.errorMessage,
      args.nowMs,
      ...running.bindings,
    );
}

export function touchThreadOnFinishStatement(
  db: TrackedD1,
  running: { condition: string; bindings: (number | string)[] },
  nowMs: number,
): D1PreparedStatement {
  return db
    .prepare(
      `UPDATE chat_threads SET updated_at = ?, context_revision = context_revision + 1 WHERE id = (SELECT thread_id FROM usage_runs WHERE ${running.condition})`,
    )
    .bind(nowMs, ...running.bindings);
}

// ---------------------------------------------------------------------------
// Topic
// ---------------------------------------------------------------------------

/** Publish a model topic only while the owning run is still active. */
export async function didPersistRunTopic(
  db: TrackedD1,
  runId: string,
  title: string,
): Promise<boolean> {
  const result = await db.run(
    db
      .prepare(`UPDATE chat_threads
    SET generated_title=?, updated_at=?, context_revision=context_revision+1
    WHERE id=(SELECT thread_id FROM usage_runs WHERE id=? AND status='running')`)
      .bind(title, Date.now(), runId),
  );
  return result.meta.changes > 0;
}
