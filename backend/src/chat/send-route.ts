import type { TrackedD1 } from "../db";
import type { AdmitRunResult } from "../quotas/types";
import type { ChatStreamFrame, Env, ServicePolicy, Tier } from "../types";

import { classifyError, CONFIGURATION_ERROR_MESSAGE } from "../http/public-error";
import { LlmConfigError } from "../llm/errors";
import { createLlmProvider } from "../llm/provider";
import { logEvent, maskId } from "../logger";
import { admitRunAtomic } from "../quotas/admit";
import { ContextSizeError } from "./history";
import { messageError, MessageValidationError } from "./message-error";
import { readSendRequest, type SendRequest } from "./send-request";
import { validateNewSend } from "./send-validation";

type Admitted = Extract<AdmitRunResult, { kind: "admitted" }>;
type Duplicate = Extract<AdmitRunResult, { kind: "duplicate" }>;
export type SendContext = {
  readonly db: TrackedD1;
  /** Keeps background work alive past the response (`waitUntil`). */
  readonly defer: (work: Promise<void>) => void;
};
export type AcceptedMessage = {
  admit: Admitted;
  policy: ServicePolicy;
  tier: Tier;
};

function streamResponse(body: BodyInit) {
  return new Response(body, {
    headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store" },
  });
}

export function metaFrame(
  admit: Admitted | Duplicate,
  tier: Tier,
): Extract<ChatStreamFrame, { type: "meta" }> {
  return {
    type: "meta",
    threadId: admit.threadId,
    runId: admit.runId,
    userMessageId: admit.userMessageId,
    assistantMessageId: admit.assistantMessageId,
    threadTitle: admit.threadTitle,
    generatedTitle: admit.generatedTitle,
    contextLimited: admit.contextLimited,
    tier,
    ...(admit.kind === "admitted"
      ? { model: admit.route.model, degraded: admit.degraded }
      : { replayed: true, model: admit.model, degraded: { active: false } }),
  };
}

function recoveryResponse(admit: Admitted | Duplicate, tier: Tier) {
  const frames: ChatStreamFrame[] = [
    { ...metaFrame(admit, tier), replayed: true },
    {
      type: "done",
      runId: admit.runId,
      status: admit.kind === "duplicate" ? admit.status : "running",
      text: "",
      steps: [],
      block: null,
      degraded: { active: false },
      contextLimited: admit.contextLimited,
      replayed: true,
    },
  ];
  return streamResponse(frames.map((frame) => `${JSON.stringify(frame)}\n`).join(""));
}

function blockStatus(code: string): number {
  if (code === "service_unavailable") {
    return 503;
  }
  return code === "auth_required" ? 403 : 429;
}

/** The response for an admission that did not start a run. */
function admissionRefusalResponse(
  admit: Exclude<AdmitRunResult, { kind: "admitted" | "duplicate" }>,
  r: SendRequest,
): Response {
  if (admit.kind === "conflict") {
    return messageError(409, "client_request_conflict", admit.message);
  }
  if (admit.kind === "not_found") {
    return messageError(404, "thread_not_found", admit.message);
  }
  logEvent("warn", "chat_admit_blocked", {
    browserId: maskId(r.browserId),
    block: admit.block,
    course: r.course,
    docId: r.docId,
  });
  const status = blockStatus(admit.block.code);
  return messageError(status, admit.block.code, "Запрос отклонен по ограничениям чата.", {
    block: admit.block,
    ...(admit.block.retryAfterSec !== undefined &&
      admit.block.retryAfterSec !== null &&
      admit.block.retryAfterSec !== 0 && { retryAfterSec: admit.block.retryAfterSec }),
  });
}

/** Reserves quota and records the question; validation failures and context overflow become responses. */
async function admitSend(
  env: Env,
  { db, defer }: SendContext,
  r: SendRequest,
): Promise<{ admit: AdmitRunResult } | { response: Response }> {
  try {
    const admit = await admitRunAtomic(
      db,
      r.policy,
      {
        env,
        axes: {
          tier: r.identity.tier,
          telegramId: r.identity.telegramId,
          browserId: r.browserId,
          // The address of this request. The allowance stores none: a phone changes networks.
          ipAddress: r.clientIp,
          fingerprint: r.identity.fingerprint,
        },
        clientRequestId: r.clientRequestId,
        payloadHash: r.payloadHash,
        threadId: r.frame.threadId ?? null,
        retryAssistantMessageId: r.retryAssistantMessageId,
        course: r.course,
        docId: r.docId,
        questionText: r.questionText,
        quote: r.quote,
        defer,
        // Only a question needs a model key, and only the key of its route's connection, so this
        // is checked here and not for every request of the Worker.
        validateConnection: (connection) => {
          createLlmProvider(env, connection);
        },
      },
      async () => {
        await validateNewSend(db, r);
      },
    );
    return { admit };
  } catch (error) {
    if (error instanceof MessageValidationError) {
      return { response: error.response };
    }
    if (error instanceof LlmConfigError) {
      logEvent("error", "configuration_error", { message: error.message });
      return { response: messageError(503, "configuration_error", CONFIGURATION_ERROR_MESSAGE) };
    }
    if (error instanceof ContextSizeError) {
      return {
        response: messageError(
          400,
          "context_too_large",
          "Контекст вопроса слишком большой. Сократи вопрос или цитату и попробуй снова.",
        ),
      };
    }
    throw error;
  }
}

export async function postMessage(
  env: Env,
  { db, defer }: SendContext,
  request: Request,
): Promise<Response> {
  const parsed = await readSendRequest(env, db, request);
  if ("response" in parsed) {
    return parsed.response;
  }
  const r = parsed.value;
  const tier = r.identity.tier;

  const admission = await admitSend(env, { db, defer }, r);
  if ("response" in admission) {
    return admission.response;
  }
  const { admit } = admission;
  if (admit.kind === "duplicate") {
    return recoveryResponse(admit, tier);
  }
  if (admit.kind !== "admitted") {
    return admissionRefusalResponse(admit, r);
  }

  try {
    const runner = env.CHAT_RUNNER.get(env.CHAT_RUNNER.idFromName(admit.runId));
    return streamResponse(await runner.startMessage({ admit, tier, policy: r.policy }));
  } catch (error) {
    // D1 has committed. The runner may already have started. Return the durable run ID so
    // the client polls the result or its deadline without resending and double-charging.
    logEvent("error", "chat_run_handoff_uncertain", {
      runId: admit.runId,
      code: classifyError(error).code,
    });
    return recoveryResponse(admit, tier);
  }
}
