import type { TrackedD1 } from "../db";
import type { Env } from "../types";

import { resolveBrowserToken, verifyActiveSession } from "../auth/session";
import { BROWSER_TOKEN_MESSAGE } from "../http/public-error";
import { readRunAfterExpiry } from "../quotas/finalize";
import { readRunStatus } from "../quotas/usage-repo";

const RUN_NOT_FOUND_MESSAGE = "Этот ответ не найден. Обнови страницу.";

type RunCall = {
  readonly db: TrackedD1;
  readonly env: Env;
  readonly request: Request;
  readonly sessionToken: null | string;
};

type RunResponse = { status: number; body: Record<string, unknown> };

const RUN_NOT_FOUND: RunResponse = {
  status: 404,
  body: { code: "run_not_found", message: RUN_NOT_FOUND_MESSAGE },
};

type Run = NonNullable<Awaited<ReturnType<typeof readRunStatus>>>;

/** Returns the caller's own run, or the refusal to send instead. */
async function ownRun(
  { db, env, request, sessionToken }: RunCall,
  runId: string,
): Promise<{ readonly refusal: RunResponse } | { readonly run: Run }> {
  const btCheck = await resolveBrowserToken(
    env.BROWSER_TOKEN_SECRET,
    request.headers.get("X-Browser-Token"),
  );
  if (btCheck.status === "missing") {
    const body = { code: "unauthorized", message: BROWSER_TOKEN_MESSAGE };
    return { refusal: { status: 401, body } };
  }
  const session = await verifyActiveSession(env, sessionToken, btCheck.browserId);
  const run = await readRunStatus(db, runId);
  if (run === null) {
    return { refusal: RUN_NOT_FOUND };
  }
  const isRunOwner =
    run.telegram_id === null
      ? run.browser_id === btCheck.browserId
      : run.telegram_id === session?.telegramId;
  if (!isRunOwner) {
    const body = { code: "forbidden", message: RUN_NOT_FOUND_MESSAGE };
    return { refusal: { status: 403, body } };
  }
  return { run };
}

async function runStatus(db: TrackedD1, run: Run): Promise<RunResponse> {
  const nowMs = Date.now();
  const current =
    run.status === "running" && run.expires_at < nowMs
      ? await readRunAfterExpiry(db, run, nowMs)
      : run;
  if (current === null) {
    return RUN_NOT_FOUND;
  }
  return {
    status: 200,
    body: {
      runId: run.id,
      status: current.status,
      expiresAt: current.expires_at,
      assistantMessageId: run.assistant_message_id,
      threadId: run.thread_id,
    },
  };
}

/**
GET /v1/runs/:runId/status and the stop request.
Compact recovery status check: 1 PK read + owner verification, NO budget/quota recomputation.
*/
export async function handleRunRequest(
  call: RunCall,
  runId: string,
  action: "status" | "stop",
): Promise<RunResponse> {
  const found = await ownRun(call, runId);
  if ("refusal" in found) {
    return found.refusal;
  }
  const { run } = found;
  if (action === "status") {
    return await runStatus(call.db, run);
  }
  if (run.status === "running") {
    await call.env.CHAT_RUNNER.get(call.env.CHAT_RUNNER.idFromName(run.id)).stopMessage();
  }
  return { status: 204, body: {} };
}
