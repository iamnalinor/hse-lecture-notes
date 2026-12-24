import type { TrackedD1 } from "../db";
import type { AssignedTier, BucketModel, QuotaBucket, ServicePolicy, Tier } from "../types";
import type { AdmitRunParams, AdmitRunResult, IdentityAxes, QuotaEvaluation } from "./types";

import { decodeStoredQuote, type PreparedTurnContext, prepareTurnContext } from "../chat/history";
import {
  createThreadStatement,
  insertAssistantPlaceholderStatement,
  insertUserMessageStatement,
  isThreadOwnedBy,
  readRetryTarget,
  readThread,
  resetAssistantForRetryStatement,
  savePromptContextStatement,
  selectMaxSeqStatement,
  selectThreadStatement,
  threadContextGuard,
  threadOwnerGuard,
  type ThreadRow,
  touchThreadForRunStatement,
} from "../chat/thread-repo";
import { displayThreadTitle } from "../chat/thread-title";
import { randomToken } from "../crypto";
import { defined } from "../defined";
import { llmProviderIdentity } from "../llm/provider";
import { type ModelRoute, resolveModelRoute } from "../pricing";
import { isNonEmpty } from "../text";
import { reportAdmissionAlerts } from "./alerts";
import { addReserveStatement, budgetLimits } from "./budget-repo";
import { evaluateQuotasAndBudgets } from "./evaluate";
import { sweepExpiredRuns } from "./finalize";
import { dailyLimit, isGuestAxes } from "./policy";
import { DAY_MS, hourBucketTs, WEEK_MS } from "./time";
import {
  type AdmissionRefusal,
  admissionRefusalStatement,
  type CountColumn,
  findRunByClientRequest,
  identityQuotaGuard,
  type IdentityValue,
  insertRunStatement,
} from "./usage-repo";

/** What one admission attempt resolves to; `reevaluate` makes the caller start over on fresh state. */
type Outcome = AdmitRunResult | { kind: "reevaluate" };

/** A step either yields a value for the next step or ends the attempt with an outcome. */
type Step<T> = { stop: Outcome } | { value: T };

type Owner = {
  isGuest: boolean;
  browserId: string;
  telegramId: null | number;
};

type ThreadState = {
  threadId: string;
  creatingThread: boolean;
  nextSeq: number;
  contextLimited: boolean;
  contextRevision: number;
  generatedTitle: null | string;
  threadTitle: string;
};

type Question = Pick<AdmitRunParams, "course" | "docId" | "questionText" | "quote">;

type QuestionPlan = {
  question: Question;
  questionCreatedAt: number;
  userMessageId: string;
  assistantMessageId: string;
  /** Set when the run re-answers the latest exchange instead of adding a new one. */
  retryAssistantSeq: null | number;
};

type RoutedContext = {
  evalRes: QuotaEvaluation;
  preparedContext: PreparedTurnContext;
  contextLimited: boolean;
};

function configuredRoute(policy: ServicePolicy, tier: Tier, bucket: QuotaBucket): BucketModel {
  if (bucket === "high") {
    return policy.routes?.high?.[tier as AssignedTier] ?? policy.buckets.high;
  }
  if (bucket === "low") {
    return policy.routes?.low?.[tier] ?? policy.buckets.low;
  }
  const priority = policy.priorityBuckets?.find(({ id }) => id === bucket);
  if (priority === undefined) {
    throw new Error("Configured quota bucket is unavailable");
  }
  return priority;
}

export async function admitRunAtomic(
  db: TrackedD1,
  policy: ServicePolicy,
  params: AdmitRunParams,
  validateNewRequest?: () => Promise<void>,
): Promise<AdmitRunResult> {
  // A second transaction may have occupied the last slot after the preflight.
  // Re-evaluation returns its precise block or chooses the next available bucket.
  for (let attempt = 0; attempt < 3; attempt++) {
    const result = await tryAdmitRun(db, policy, params, validateNewRequest);
    if (result.kind !== "reevaluate") {
      return result;
    }
  }
  return {
    kind: "conflict",
    message: "История чата изменилась. Попробуй отправить вопрос еще раз.",
  };
}

async function tryAdmitRun(
  db: TrackedD1,
  policy: ServicePolicy,
  params: AdmitRunParams,
  validateNewRequest?: () => Promise<void>,
): Promise<Outcome> {
  const nowMs = params.nowMs ?? Date.now();
  const owner: Owner = {
    isGuest: isGuestAxes(params.axes),
    browserId: params.axes.browserId,
    telegramId: params.axes.telegramId,
  };
  const ownerKey = owner.isGuest ? `br:${owner.browserId}` : `tg:${owner.telegramId}`;

  // 1. Check idempotency across both current owner_key and guest br:<browserId> (survives login!)
  const replay = await replayDuplicate(db, params, owner, ownerKey);
  if (replay !== null) {
    return replay;
  }

  // Existing requests survive changes to current source and policy.
  await validateNewRequest?.();

  // 2. Sweep any expired running slots before evaluating limits
  await sweepExpiredRuns(db, nowMs);

  // 3. Evaluate budgets, quotas, concurrency & rate limits
  const firstEvaluation = await evaluateQuotasAndBudgets(db, policy, params.axes, nowMs, {
    checkConcurrency: true,
    checkRateLimit: true,
  });

  // 4. Verify existing thread ownership or prepare new thread
  const threadStep = await loadThreadState(db, params, owner);
  if ("stop" in threadStep) {
    return threadStep.stop;
  }
  const thread = threadStep.value;

  // 5. Route by quota; a long thread can only use the low bucket
  const evaluateLow = async () =>
    await evaluateQuotasAndBudgets(db, policy, params.axes, nowMs, { forceLow: true });
  let possibleLow: QuotaEvaluation | undefined;
  let evalRes = firstEvaluation;
  if (thread.contextLimited) {
    evalRes = await evaluateLow();
  } else if (
    evalRes.bucket !== "low" &&
    evalRes.block?.code === "global_budget_exceeded" &&
    evalRes.budget.globalActual7d +
      evalRes.budget.globalReserved +
      policy.budgets.reserveLowMicros <=
      policy.budgets.weeklyGlobalUsdMicros
  ) {
    // Only a permitted smaller reservation can overturn this denial during history routing.
    possibleLow = await evaluateLow();
  }
  if (evalRes.block !== null && possibleLow?.allowed !== true) {
    await reportAdmissionAlerts(params.env, db, policy, evalRes, nowMs);
    return { kind: "blocked", block: evalRes.block, degraded: evalRes.degraded };
  }

  // 6. The question: the new one, or the latest exchange when retrying
  const questionStep = await resolveQuestion(db, params, thread, nowMs);
  if ("stop" in questionStep) {
    return questionStep.stop;
  }
  const questionPlan = questionStep.value;

  // 7. Build the prompt context; hitting the history limit re-routes to the low bucket
  const tier = owner.isGuest ? "guest" : params.axes.tier;
  const routedStep = await routeWithContext(
    { db, policy, params, nowMs, tier },
    thread,
    questionPlan,
    evalRes,
    possibleLow,
    evaluateLow,
  );
  if ("stop" in routedStep) {
    return routedStep.stop;
  }
  const { preparedContext, contextLimited } = routedStep.value;
  evalRes = routedStep.value.evalRes;

  // 8. One batch: the run row gates every other write
  const runId = `run_${randomToken(12)}`;
  const route = resolveModelRoute(configuredRoute(policy, tier, evalRes.bucket));
  params.validateConnection?.(route.connection);
  const refusal = await writeAdmission(db, policy, {
    params,
    owner,
    ownerKey,
    nowMs,
    runId,
    route,
    thread,
    questionPlan,
    evalRes,
    preparedContext,
    contextLimited,
  });
  if (refusal !== null) {
    return refusal;
  }

  return {
    kind: "admitted",
    question: questionPlan.question,
    contextLimited,
    preparedContext,
    questionCreatedAt: questionPlan.questionCreatedAt,
    generationDeadlineMs: nowMs + policy.maxRunDurationMs,
    runId,
    threadId: thread.threadId,
    threadTitle: thread.threadTitle,
    generatedTitle: thread.generatedTitle,
    requestTitle: !isNonEmpty(thread.generatedTitle),
    userMessageId: questionPlan.userMessageId,
    assistantMessageId: questionPlan.assistantMessageId,
    bucket: evalRes.bucket,
    route,
    reserveMicros: evalRes.reserveMicros,
    degraded: evalRes.degraded,
  };
}

// ---------------------------------------------------------------------------
// Steps
// ---------------------------------------------------------------------------

// Readers see these messages in the chat.
const THREAD_GONE = "Этого чата больше нет. Начни новый чат.";
const STALE_RETRY = "Повторить можно только последний ответ. Обнови страницу, чтобы увидеть его.";

/** A request that was already admitted returns its run; the same id with other content is a conflict. */
async function replayDuplicate(
  db: TrackedD1,
  params: AdmitRunParams,
  owner: Owner,
  ownerKey: string,
): Promise<null | Outcome> {
  const run = await findRunByClientRequest(
    db,
    owner.isGuest,
    ownerKey,
    owner.browserId,
    params.clientRequestId,
  );
  if (run === null) {
    return null;
  }

  // Verify current caller actually owns the duplicate's thread
  const thread = await readThread(db, run.thread_id);
  if (!isThreadOwnedBy(thread, owner) || run.payload_hash !== params.payloadHash) {
    return {
      kind: "conflict",
      message: "Этот вопрос уже отправлен с другим содержанием. Обнови страницу.",
    };
  }
  return {
    kind: "duplicate",
    contextLimited: Boolean(thread.context_limited),
    runId: run.id,
    threadId: run.thread_id,
    threadTitle: displayThreadTitle(thread.generated_title, thread.first_question),
    generatedTitle: thread.generated_title,
    userMessageId: run.user_message_id,
    assistantMessageId: run.assistant_message_id,
    status: run.status,
    model: run.model,
  };
}

async function loadThreadState(
  db: TrackedD1,
  params: AdmitRunParams,
  owner: Owner,
): Promise<Step<ThreadState>> {
  if (!isNonEmpty(params.threadId)) {
    return {
      value: {
        threadId: `thr_${randomToken(12)}`,
        creatingThread: true,
        nextSeq: 1,
        contextLimited: false,
        contextRevision: 0,
        generatedTitle: null,
        threadTitle: displayThreadTitle(null, params.questionText),
      },
    };
  }

  const [threadRes, seqRes] = await db.batch([
    selectThreadStatement(db, params.threadId),
    selectMaxSeqStatement(db, params.threadId),
  ]);
  const thread = threadRes?.results[0] as ThreadRow | undefined;
  if (!isThreadOwnedBy(thread, owner)) {
    return { stop: { kind: "not_found", message: THREAD_GONE } };
  }
  return {
    value: {
      threadId: params.threadId,
      creatingThread: false,
      nextSeq: Number(seqRes?.results[0]?.max_seq ?? 0) + 1,
      contextLimited: Boolean(thread.context_limited),
      contextRevision: thread.context_revision,
      generatedTitle: thread.generated_title,
      threadTitle: displayThreadTitle(thread.generated_title, thread.first_question),
    },
  };
}

async function resolveQuestion(
  db: TrackedD1,
  params: AdmitRunParams,
  thread: ThreadState,
  nowMs: number,
): Promise<Step<QuestionPlan>> {
  const plan: QuestionPlan = {
    question: {
      course: params.course,
      docId: params.docId,
      questionText: params.questionText,
      quote: params.quote,
    },
    questionCreatedAt: nowMs,
    userMessageId: `msg_${randomToken(12)}`,
    assistantMessageId: `msg_${randomToken(12)}`,
    retryAssistantSeq: null,
  };
  if (!isNonEmpty(params.retryAssistantMessageId)) {
    return { value: plan };
  }

  const target = await readRetryTarget(db, thread.threadId, params.retryAssistantMessageId);
  if (target?.seq !== thread.nextSeq - 1) {
    return {
      stop: { kind: "conflict", message: STALE_RETRY },
    };
  }
  return {
    value: {
      question: {
        course: target.course,
        docId: target.doc_id,
        questionText: target.content_tex,
        quote: decodeStoredQuote(target.quote_json),
      },
      questionCreatedAt: target.created_at,
      userMessageId: target.user_id,
      assistantMessageId: target.id,
      retryAssistantSeq: target.seq,
    },
  };
}

/** The prompt context was built from a history that has since changed. */
function isStaleContext(thread: ThreadState, prepared: PreparedTurnContext): boolean {
  return (
    !thread.creatingThread &&
    (prepared.expectedMaxSeq !== thread.nextSeq - 1 ||
      prepared.expectedContextRevision !== thread.contextRevision)
  );
}

async function routeWithContext(
  env: {
    db: TrackedD1;
    policy: ServicePolicy;
    params: AdmitRunParams;
    nowMs: number;
    tier: Tier;
  },
  thread: ThreadState,
  questionPlan: QuestionPlan,
  initial: QuotaEvaluation,
  possibleLow: QuotaEvaluation | undefined,
  evaluateLow: () => Promise<QuotaEvaluation>,
): Promise<Step<RoutedContext>> {
  const { db, policy, params, nowMs, tier } = env;
  const prepare = async (bucket: QuotaBucket) => {
    const { model, effort, connection } = configuredRoute(policy, tier, bucket);
    return await prepareTurnContext(db, {
      threadId: thread.creatingThread ? null : thread.threadId,
      retryAssistantMessageId: params.retryAssistantMessageId,
      ...questionPlan.question,
      createdAt: questionPlan.questionCreatedAt,
      generatedTitle: thread.generatedTitle,
      route: {
        provider: await llmProviderIdentity(params.env, connection),
        model,
        effort,
      },
      limits: policy,
    });
  };

  let evalRes = initial;
  let isContextLimited = thread.contextLimited;
  let preparedContext = await prepare(evalRes.bucket);
  if (isStaleContext(thread, preparedContext)) {
    return { stop: { kind: "reevaluate" } };
  }
  if (!isContextLimited && preparedContext.history.limitReached) {
    isContextLimited = true;
    const candidateBucket = evalRes.bucket;
    evalRes = possibleLow ?? (await evaluateLow());
    if (candidateBucket !== "low" && evalRes.block === null) {
      preparedContext = await prepare("low");
    }
    if (isStaleContext(thread, preparedContext)) {
      return { stop: { kind: "reevaluate" } };
    }
  }
  await reportAdmissionAlerts(params.env, db, policy, evalRes, nowMs);
  return evalRes.block === null
    ? { value: { evalRes, preparedContext, contextLimited: isContextLimited } }
    : { stop: { kind: "blocked", block: evalRes.block, degraded: evalRes.degraded } };
}

/** Columns an admission counts the identity on: browser always; IP and fingerprint for guests, account otherwise. */
function admissionIdentifiers(axes: IdentityAxes, owner: Owner): [CountColumn, IdentityValue][] {
  const identifiers: [CountColumn, IdentityValue][] = [["browser_id", axes.browserId]];
  if (owner.isGuest) {
    identifiers.push(["ip_address", axes.ipAddress]);
    if (isNonEmpty(axes.fingerprint)) {
      identifiers.push(["fingerprint", axes.fingerprint]);
    }
  } else {
    identifiers.push(["telegram_id", defined(axes.telegramId)]);
  }
  return identifiers;
}

type AdmissionWrite = {
  params: AdmitRunParams;
  owner: Owner;
  ownerKey: string;
  nowMs: number;
  runId: string;
  route: ModelRoute;
  thread: ThreadState;
  questionPlan: QuestionPlan;
  evalRes: QuotaEvaluation;
  preparedContext: PreparedTurnContext;
  contextLimited: boolean;
};

/**
Writes the run, thread, messages and reservation in one batch. The run row gates every write:
a denied reservation cannot leave behind a thread, messages, or a partially reset retry.
Returns the outcome that ends the attempt when the run was not admitted, otherwise null.
*/
async function writeAdmission(
  db: TrackedD1,
  policy: ServicePolicy,
  w: AdmissionWrite,
): Promise<null | Outcome> {
  const { params, owner, thread, questionPlan, evalRes, nowMs, runId } = w;
  const { threadId, creatingThread } = thread;
  const { retryAssistantSeq } = questionPlan;

  const quotaGuard = identityQuotaGuard(
    admissionIdentifiers(params.axes, owner),
    evalRes.bucket,
    dailyLimit(policy, params.axes, evalRes.bucket),
    policy.rateLimitPerMinute,
    nowMs,
  );
  const threadGuard = threadOwnerGuard(
    creatingThread,
    owner.isGuest,
    threadId,
    owner.browserId,
    owner.telegramId,
  );
  const contextGuard = threadContextGuard(
    creatingThread,
    threadId,
    w.preparedContext.expectedContextRevision,
    w.preparedContext.expectedMaxSeq,
  );

  const insertStmts: D1PreparedStatement[] = [
    insertRunStatement(
      db,
      {
        runId,
        ownerKey: w.ownerKey,
        clientRequestId: params.clientRequestId,
        payloadHash: params.payloadHash,
        threadId,
        userMessageId: questionPlan.userMessageId,
        assistantMessageId: questionPlan.assistantMessageId,
        nowMs,
        expiresAt: nowMs + policy.staleRunTimeoutMs,
        tier: owner.isGuest ? "guest" : params.axes.tier,
        bucket: evalRes.bucket,
        model: w.route.model,
        pricingVersion: w.route.pricing_version,
        pricingJson: w.route.pricing === undefined ? null : JSON.stringify(w.route.pricing),
        effort: w.route.effort,
        telegramId: owner.isGuest ? null : params.axes.telegramId,
        browserId: params.axes.browserId,
        ipAddress: params.axes.ipAddress,
        fingerprint: params.axes.fingerprint,
        provider: w.preparedContext.provenance.provider,
        reserveMicros: evalRes.reserveMicros,
        isGuest: owner.isGuest,
        budgetBindings: budgetLimits(policy, nowMs),
        retryAssistantSeq,
      },
      quotaGuard,
      threadGuard,
      contextGuard,
    ),
    creatingThread
      ? createThreadStatement(db, {
          threadId,
          browserId: owner.isGuest ? owner.browserId : null,
          telegramId: owner.isGuest ? null : owner.telegramId,
          nowMs,
          contextLimited: w.contextLimited,
          runId,
        })
      : touchThreadForRunStatement(db, {
          threadId,
          nowMs,
          contextLimited: w.contextLimited,
          runId,
        }),
  ];

  if (retryAssistantSeq === null) {
    insertStmts.push(
      insertUserMessageStatement(db, {
        messageId: questionPlan.userMessageId,
        threadId,
        course: params.course,
        docId: params.docId,
        seq: thread.nextSeq,
        contentTex: params.questionText,
        quoteJson: params.quote === null ? null : JSON.stringify(params.quote),
        runId,
        nowMs,
      }),
      insertAssistantPlaceholderStatement(db, {
        messageId: questionPlan.assistantMessageId,
        threadId,
        course: params.course,
        docId: params.docId,
        seq: thread.nextSeq + 1,
        runId,
        nowMs,
      }),
    );
  } else {
    insertStmts.push(
      resetAssistantForRetryStatement(db, {
        runId,
        nowMs,
        assistantMessageId: questionPlan.assistantMessageId,
      }),
    );
  }

  insertStmts.push(
    savePromptContextStatement(db, {
      userMessageId: questionPlan.userMessageId,
      snapshotJson: JSON.stringify(w.preparedContext.snapshot),
      runId,
    }),
    addReserveStatement(db, runId, evalRes.reserveMicros, owner.isGuest, nowMs),
  );

  try {
    // Report a lost race using the same transaction snapshot.
    insertStmts.push(
      admissionRefusalStatement(db, {
        runId,
        threadGuard,
        contextGuard,
        retryAssistantSeq,
        threadId,
        reserveMicros: evalRes.reserveMicros,
        isGuest: owner.isGuest,
        weekCutoff: hourBucketTs(nowMs - WEEK_MS),
        weeklyGlobalUsdMicros: policy.budgets.weeklyGlobalUsdMicros,
        dayCutoff: hourBucketTs(nowMs - DAY_MS),
        dailyGuestUsdMicros: policy.budgets.dailyGuestUsdMicros,
      }),
    );
    const result = await db.batch<{ reason: AdmissionRefusal }>(insertStmts);
    if (result[0]?.meta.changes === 1) {
      return null;
    }
    const reason = result.at(-1)?.results[0]?.reason;
    if (!isNonEmpty(reason)) {
      throw new Error("Budget reserve row missing");
    }
    return refusalOutcome(reason, evalRes);
  } catch (error) {
    return mapAdmissionError(error, evalRes);
  }
}

function refusalOutcome(reason: AdmissionRefusal, evalRes: QuotaEvaluation): Outcome {
  if (reason === "thread_changed") {
    return { kind: "not_found", message: THREAD_GONE };
  }
  if (reason === "reevaluate") {
    return { kind: "reevaluate" };
  }
  if (reason === "stale_retry") {
    return { kind: "conflict", message: STALE_RETRY };
  }
  return { kind: "blocked", block: { code: reason }, degraded: evalRes.degraded };
}

/** Unique-index violations are lost races between concurrent admissions; anything else is a bug. */
function mapAdmissionError(err: unknown, evalRes: QuotaEvaluation): Outcome {
  const msg = err instanceof Error ? err.message : String(err);
  if (
    msg.includes("idx_usage_runs_active_thread") ||
    msg.includes("UNIQUE constraint failed: usage_runs.thread_id")
  ) {
    return { kind: "blocked", block: { code: "concurrent_run" }, degraded: evalRes.degraded };
  }
  if (
    msg.includes("idx_usage_runs_idempotency") ||
    msg.includes("UNIQUE constraint failed: usage_runs.owner_key")
  ) {
    return {
      kind: "conflict",
      message: "Вопрос уже отправлен. Повтори запрос, чтобы увидеть ответ.",
    };
  }
  throw err;
}
