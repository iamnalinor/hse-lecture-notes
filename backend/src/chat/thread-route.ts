import type { TrackedD1 } from "../db";
import type { Env } from "../types";

import { resolveBrowserToken, verifyActiveSession } from "../auth/session";
import { loadPolicy } from "../quotas/policy";
import { isNonEmpty } from "../text";
import {
  listOwnedThreads,
  selectOwnedThreadMessagesStatement,
  selectOwnedThreadStatement,
  type ThreadOwner,
} from "./thread-repo";
import { displayThreadTitle } from "./thread-title";

function safeJsonParse(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

/**
GET /v1/thread?threadId=...&beforeUpdatedAt=...
The signed browser token identifies guests and binds signed-in requests to their session.
Never selects `agent_items_json`.
*/
export async function handleGetThread(
  env: Env,
  db: TrackedD1,
  request: Request,
  url: URL,
  sessionToken: null | string,
): Promise<{ status: number; body: Record<string, unknown> }> {
  const threadIdParam = url.searchParams.get("threadId")?.trim();
  const requestedThreadId = isNonEmpty(threadIdParam) ? threadIdParam : null;
  const cursorSeq = url.searchParams.get("beforeSeq");
  const beforeSeq = cursorSeq === null ? null : Number(cursorSeq);
  if (
    cursorSeq !== null &&
    (!isNonEmpty(requestedThreadId) ||
      !/^\d+$/.test(cursorSeq) ||
      !Number.isSafeInteger(beforeSeq) ||
      Number(beforeSeq) < 1)
  ) {
    return {
      status: 400,
      body: {
        code: "invalid_cursor",
        message: "Expected a positive message sequence and threadId",
      },
    };
  }
  const beforeUpdatedAtRaw = url.searchParams.get("beforeUpdatedAt");
  const beforeUpdatedAt =
    isNonEmpty(beforeUpdatedAtRaw) && /^\d+$/.test(beforeUpdatedAtRaw)
      ? Number(beforeUpdatedAtRaw)
      : null;

  const btCheck = await resolveBrowserToken(
    env.BROWSER_TOKEN_SECRET,
    request.headers.get("X-Browser-Token"),
  );

  if (btCheck.status === "missing") {
    return { status: 401, body: { code: "unauthorized", message: "Browser token required" } };
  }
  const session = await verifyActiveSession(env, sessionToken, btCheck.browserId);

  if (sessionToken !== null && session === null) {
    return { status: 401, body: { code: "session_expired", message: "Session expired" } };
  }

  const policy = await loadPolicy(db);
  const pageSize = policy.threadsPageSize;

  // Query threads list (1 query)
  const owner: ThreadOwner =
    session === null ? { browserId: btCheck.browserId } : { telegramId: session.telegramId };
  const beforeId = url.searchParams.get("beforeId");
  const threadsRes = await listOwnedThreads(db, owner, {
    beforeUpdatedAt,
    beforeId,
    limit: pageSize + 1,
  });

  const threads = threadsRes.results.slice(0, pageSize).map((t) => ({
    id: t.id,
    title: displayThreadTitle(t.generated_title, t.first_question),
    generatedTitle: t.generated_title,
    contextLimited: Boolean(t.context_limited),
    updatedAt: t.updated_at,
  }));

  const targetThreadId =
    requestedThreadId ?? (beforeUpdatedAt === null ? threads[0]?.id : null) ?? null;
  let thread: null | Record<string, unknown> = null;
  let isRequestedThreadMissing = false;

  if (isNonEmpty(targetThreadId)) {
    // Verify ownership + fetch last 50 messages (WITHOUT agent_items_json) in 1 batch
    const [thrRes, msgRes] = await db.batch([
      selectOwnedThreadStatement(db, targetThreadId, owner),
      selectOwnedThreadMessagesStatement(db, targetThreadId, owner, { beforeSeq }),
    ]);

    const thrRow = thrRes?.results[0] as
      | undefined
      | {
          id: string;
          first_question: null | string;
          generated_title: null | string;
          context_limited: number;
          created_at: number;
          updated_at: number;
        };

    if (thrRow === undefined) {
      if (isNonEmpty(requestedThreadId)) {
        isRequestedThreadMissing = true;
      }
    } else {
      const rows = msgRes?.results ?? [];
      const messages = rows
        .slice(0, 50)
        .toReversed()
        .map((m) => ({
          id: m.id,
          seq: m.seq,
          page: { course: m.course, docId: m.doc_id },
          role: m.role,
          status: m.status,
          contentTex: m.content_tex,
          quote: typeof m.quote_json === "string" ? safeJsonParse(m.quote_json) : null,
          suggestion: typeof m.suggestion === "string" ? m.suggestion : null,
          steps: typeof m.steps_json === "string" ? safeJsonParse(m.steps_json) : [],
          errorMessage: m.error_message ?? null,
          runId: m.run_id ?? null,
          ...(typeof m.client_request_id === "string" && { clientRequestId: m.client_request_id }),
          createdAt: m.created_at,
          updatedAt: m.updated_at,
        }));
      thread = {
        id: thrRow.id,
        title: displayThreadTitle(thrRow.generated_title, thrRow.first_question),
        generatedTitle: thrRow.generated_title,
        contextLimited: Boolean(thrRow.context_limited),
        createdAt: thrRow.created_at,
        updatedAt: thrRow.updated_at,
        beforeSeq: rows.length > 50 ? messages[0]?.seq : null,
        messages,
      };
    }
  }

  return {
    status: 200,
    body: {
      threads,
      hasMore: threadsRes.results.length > pageSize,
      thread,
      requestedThreadMissing: isRequestedThreadMissing,
    },
  };
}
