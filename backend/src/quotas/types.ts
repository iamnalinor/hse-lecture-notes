import type { PreparedTurnContext } from "../chat/history";
import type { ModelRoute } from "../pricing";
import type {
  BlockInfo,
  DegradedInfo,
  Env,
  MessageStatus,
  ModelId,
  QuotaBucket,
  QuotePayload,
  RunStatus,
  Tier,
  TurnSuggestion,
} from "../types";

export type BudgetSnapshot = {
  globalActual7d: number;
  guestActual24h: number;
  globalReserved: number;
  guestReserved: number;
};

export type IdentityAxes = {
  tier: Tier;
  telegramId: null | number;
  browserId: string;
  ipAddress: string;
  fingerprint: string;
};

export type QuotaEvaluation = {
  allowed: boolean;
  bucket: QuotaBucket;
  reserveMicros: number;
  degraded: DegradedInfo;
  block: BlockInfo | null;
  weeklyWarnTriggered: boolean;
  budget: BudgetSnapshot;
};

export type EvaluationOptions = {
  checkConcurrency?: boolean;
  checkRateLimit?: boolean;
  forceLow?: boolean;
  recoverExpiredGuestQuota?: boolean;
};

/** A running run past its deadline: the minimum needed to settle it. */
export type ExpiredRun = {
  id: string;
  actual_cost_micros: number;
};

export type FinalizeRunInput = {
  runId: string;
  finalStatus: Exclude<RunStatus, "running">;
  messageStatus: MessageStatus;
  contentTex?: string;
  stepsJson?: null | string;
  agentItemsJson?: null | string;
  metadata?: TurnSuggestion;
  errorMessage?: null | string;
  errorCode?: null | string;
  actualCostMicros: number;
  isCostUncertain: boolean;
  uncertaintyEstimated?: boolean;
  estimatedPromptChars?: number;
  streamedOutputChars?: number;
  inputTokens?: number;
  cachedTokens?: number;
  cacheWriteTokens?: number;
  outputTokens?: number;
  toolRounds?: number;
  toolCalls?: number;
  nowMs?: number;
};

export type CheckpointRoundParams = {
  runId: string;
  tier: Tier;
  bucket: QuotaBucket;
  currentReservedMicros: number;
  cumulativeActualMicros: number;
  inputTokens: number;
  cachedTokens: number;
  cacheWriteTokens: number;
  outputTokens: number;
  toolRounds: number;
  toolCalls: number;
  nowMs: number;
};

export type AdmitRunParams = {
  env: Pick<
    Env,
    | "LLM_CONNECTIONS"
    | "LLM_PROVIDER"
    | "OPENAI_BASE_URL"
    | "OWNER_TELEGRAM_ID"
    | "TELEGRAM_BOT_TOKEN"
  >;
  axes: IdentityAxes;
  clientRequestId: string;
  payloadHash: string;
  threadId: null | string;
  retryAssistantMessageId?: null | string;
  course: string;
  docId: string;
  questionText: string;
  quote: null | QuotePayload;
  nowMs?: number;
  validateConnection?: (connection: string | undefined) => void;
  /** Keeps background work alive past the response (`waitUntil`). */
  defer?: (work: Promise<void>) => void;
};

export type AdmitRunResult =
  | {
      kind: "admitted";
      question: Pick<AdmitRunParams, "course" | "docId" | "questionText" | "quote">;
      contextLimited: boolean;
      preparedContext: PreparedTurnContext;
      questionCreatedAt: number;
      generationDeadlineMs: number;
      runId: string;
      threadId: string;
      threadTitle: string;
      generatedTitle: null | string;
      userMessageId: string;
      assistantMessageId: string;
      bucket: QuotaBucket;
      route: ModelRoute;
      reserveMicros: number;
      degraded: DegradedInfo;
    }
  | {
      kind: "blocked";
      block: BlockInfo;
      degraded: DegradedInfo;
    }
  | {
      kind: "conflict";
      message: string;
    }
  | {
      kind: "duplicate";
      contextLimited: boolean;
      runId: string;
      threadId: string;
      threadTitle: string;
      generatedTitle: null | string;
      userMessageId: string;
      assistantMessageId: string;
      status: RunStatus;
      model: ModelId;
    }
  | {
      kind: "not_found";
      message: string;
    };
