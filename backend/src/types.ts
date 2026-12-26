import type { HomeworkSync } from "./aiya/runner";
import type { ChatRunner } from "./chat/runner";
import type { GradesSync } from "./grades/runner";
import type { ModelPricing } from "./pricing";

export type FetchLike = (input: Request | string | URL, init?: RequestInit) => Promise<Response>;

export type AccountTier = "default" | "extended" | "student";
export type AssignedTier = Exclude<AccountTier, "default">;
export type Tier = "guest" | AccountTier;
// eslint-disable-next-line sonarjs/redundant-type-aliases -- the name says which string a field holds
export type QuotaBucket = string;
// eslint-disable-next-line sonarjs/redundant-type-aliases -- the name says which string a field holds
export type ModelId = string;
export type RunStatus = "done" | "error" | "incomplete" | "running" | "stopped";
export type MessageStatus = "done" | "error" | "incomplete" | "running" | "stopped";

export type Env = {
  DB: D1Database;
  HOMEWORK_SYNC: DurableObjectNamespace<HomeworkSync>;
  GRADES_SYNC: DurableObjectNamespace<GradesSync>;
  CHAT_RUNNER: DurableObjectNamespace<ChatRunner>;
  VECTORIZE?: VectorizeIndex;
  AI?: Ai;
  ARCHIVE_BUCKET?: R2Bucket;
  /** Rate limit bindings; limits and their reasons are in `wrangler.jsonc` (`rate-limit/limiter.ts`). */
  ALLOWANCE_RATE_LIMIT_PER_NETWORK: RateLimit;
  GRADES_RATE_LIMIT_PER_BROWSER: RateLimit;
  GRADES_RATE_LIMIT_PER_NETWORK: RateLimit;
  RELAY_RATE_LIMIT_PER_BROWSER: RateLimit;
  RELAY_RATE_LIMIT_PER_NETWORK: RateLimit;

  // Vars
  LLM_PROVIDER?: string;
  OPENAI_BASE_URL?: string;
  ANTHROPIC_BASE_URL?: string;
  ALLOWED_ORIGINS: string;
  EJUDGE_RELAY_TARGETS?: string;
  TURNSTILE_EXPECTED_HOSTNAMES: string;
  TELEGRAM_JWKS_URL: string;
  TELEGRAM_ISSUER: string;

  // Secrets
  OPENAI_API_KEY?: string;
  ANTHROPIC_API_KEY?: string;
  LLM_CONNECTIONS?: string;
  ALLOWANCE_JWT_SECRET: string;
  BROWSER_TOKEN_SECRET: string;
  TURNSTILE_SECRET_KEY: string;
  TELEGRAM_BOT_TOKEN?: string;
  TELEGRAM_CLIENT_ID: string;
  OWNER_TELEGRAM_ID?: string;
  /** Fine-grained GitHub token, Actions: write on hse-lecture-notes only; dispatches the frontend verification. */
  FRONTEND_VERIFY_GITHUB_TOKEN?: string;
};

export type BucketModel = {
  model: string;
  effort: string;
  pricingVersion: number;
  pricing?: ModelPricing;
  connection?: string;
  /** Ignored: there is no separate topic round any more. Still accepted, so stored routes validate. */
  topicToolMode?: "auto" | "forced";
};

export type PriorityBucket = BucketModel & {
  id: QuotaBucket;
  limits: Partial<Record<AssignedTier, number>>;
};

export type ServicePolicy = {
  rateLimitPerMinute: number;
  maxQuestionChars: number;
  maxQuoteChars: number;
  maxBodyBytes: number;
  maxHistoryChars: number;
  maxToolRounds: number;
  maxToolCalls: number;
  maxToolOutputChars: number;
  maxTotalToolOutputChars: number;
  maxResponseChars: number;
  maxRunDurationMs: number;
  staleRunTimeoutMs: number;
  allowanceTtlMs: number;
  sessionTtlMs: number;
  archiveAfterDays: number;
  archiveEnabled: boolean;
  archiveMaxBatches: number;
  agentReplayAfterDays: number;
  threadsPageSize: number;
  requireLoginWithoutFingerprint: boolean;
  /** Search the course materials with the question before the first model round (`chat/auto-search.ts`). Off when absent. */
  autoSearch?: boolean;
  budgets: {
    weeklyGlobalUsdMicros: number;
    weeklyWarnRatio: number;
    dailyGuestUsdMicros: number;
    reserveHighMicros: number;
    reserveLowMicros: number;
  };
  buckets: {
    high: BucketModel & { limits: Record<AssignedTier, number> };
    low: BucketModel & { limits: Record<Tier, number> };
  };
  priorityBuckets?: PriorityBucket[];
  routes?: {
    high?: Partial<Record<AssignedTier, BucketModel>>;
    low?: Partial<Record<Tier, BucketModel>>;
  };
};

export type QuotePayload = {
  messageId?: string;
  blockId?: string;
  sectionId?: string;
  label: string;
  tex: string;
};

export type ChatStep = {
  kind: "note" | "read" | "sample" | "search";
  /** `sample`: how many problems the generator gave. */
  count?: number;
  q?: string;
  target?: string;
  note?: string;
  state: "done" | "error" | "running";
  res?: string[];
  links?: string[];
  more?: number;
};

export type DegradedInfo = {
  active: boolean;
  restoresAt?: null | number;
};

export type BlockInfo = {
  code:
    | "auth_required"
    | "concurrent_run"
    | "global_budget_exceeded"
    | "guest_budget_exceeded"
    | "rate_limited"
    | "service_unavailable"
    | "tier_quota_exceeded";
  nextAvailableAt?: null | number;
  retryAfterSec?: null | number;
};

export type SessionJwtPayload = {
  typ: "session_v2";
  tgId: number;
  tgName: string;
  browserId: string;
  iat: number;
  exp: number;
};

/**
Proof that this browser passed Turnstile (`policy.allowanceTtlMs`). It names no account: the chat
reads the account from the session token on every request, and the eJudge relay reads nothing but
`browserId`.
*/
export type CaptchaAllowanceJwtPayload = {
  typ: "captcha_allowance";
  browserId: string;
  iat: number;
  exp: number;
  /** The browser fingerprint sent when the allowance was issued. Only chat guest quotas read it. */
  fingerprint?: string;
};

// =============================================================================
// Model conversation: items and tools in the OpenAI Responses format, which is also what is stored.
// Other providers convert at their own boundary (`llm/`).
// =============================================================================

export type LlmTool = {
  type: "function";
  name: string;
  description: string;
  parameters: Record<string, unknown>;
  strict?: boolean;
};

export type LlmInputItem =
  | {
      type: "function_call";
      id?: string;
      call_id: string;
      name: string;
      arguments: string;
    }
  | {
      type: "function_call_output";
      call_id: string;
      output: string;
    }
  | {
      type: "message";
      role: "assistant" | "developer" | "user";
      id?: string;
      phase?: string;
      content: { type: "input_text" | "output_text"; text: string }[];
    }
  | {
      type: "reasoning";
      id?: string;
      summary?: unknown;
      encrypted_content?: string;
      /** The thinking block of an Anthropic model as the API returned it. */
      block?: Record<string, unknown>;
      [key: string]: unknown;
    };

export type RoundTokenUsage = {
  inputTokens: number;
  cachedTokens: number;
  cacheWriteTokens: number;
  outputTokens: number;
};

export type LlmRoundRequest = {
  effort: string;
  model: ModelId;
  instructions: string;
  input: LlmInputItem[];
  tools: LlmTool[];
  maxResponseChars: number;
  toolChoice?: "auto" | "none";
  parallelToolCalls?: boolean;
  /**
  Routes requests that share a long prefix to the same cache (`prompt_cache_key` in Responses). Without it the
  static prefix (instructions and tools, ~3k tokens) was never cached across requests (production, 24–26.11.2026).
  */
  promptCacheKey?: string;
  signal: AbortSignal;
  onDelta: (delta: string) => void;
};

export type TurnSuggestion = {
  suggestion: null | string;
};
export type TurnContextSnapshot = {
  version: 1;
  contextItems: LlmInputItem[];
  userItem: LlmInputItem;
  /** The automatic search for this question, after it (`chat/auto-search.ts`). Absent when none ran. */
  retrievalItems?: LlmInputItem[];
  currentDocOrder: number;
};
export type ReplayProvenance = {
  provider: string;
  model: string;
  effort: string;
  promptVersion: string;
  toolsVersion: string;
  inputPrefixHash: string;
};
export type AgentReplayEnvelope = {
  version: 1;
  complete: boolean;
  provenance: null | ReplayProvenance;
  items: LlmInputItem[];
};
export type LlmRoundResult = {
  observedOutputChars?: number;
  responseId?: string;
  protocolViolations?: string[];
  refusal?: string;
  /** Thinking blocks of the history the API left out, for example because the text before them had changed. */
  droppedThinkingBlocks?: number;
  /** The provider expects the tool results and may continue the answer after them. */
  awaitsToolResults?: boolean;

  completed: boolean;
  status: string;
  text: string;
  truncated: boolean;
  outputItems: LlmInputItem[];
  functionCalls: {
    id?: string;
    callId: string;
    name: string;
    arguments: string;
  }[];
  usage: null | RoundTokenUsage;
};

/** When a provider wants the service calls of a turn: beside the answer's text or before it. */
export type ServiceCallOrder = "before-answer" | "beside-answer";

export type LlmProvider = {
  /** `beside-answer` when unset. */
  readonly serviceCallOrder?: ServiceCallOrder;
  runRound(req: LlmRoundRequest): Promise<LlmRoundResult>;
};

// =============================================================================
// Chat commands and streamed HTTP responses (/v1/messages)
// =============================================================================

export type ClientChatCommand =
  | {
      type: "send";
      allowanceToken: string;
      browserToken: string;
      /**
      The account this request speaks for, `null` for a guest. The field itself is required: a
      frame without it comes from a page older than the captcha allowance.
      */
      sessionToken?: null | string;
      clientRequestId: string;
      threadId?: null | string;
      retryAssistantMessageId?: null | string;
      course: string;
      docId: string;
      text: string;
      quote?: null | QuotePayload;
    }
  | {
      type: "stop";
    };

export type ChatStreamFrame =
  | {
      type: "delta";
      text: string;
    }
  | {
      type: "done";
      errorMessage?: null | string;
      suggestion?: null | string;
      contextLimited?: boolean;
      replayed?: boolean;
      runId: string;
      status: RunStatus;
      text: string;
      steps: ChatStep[];
      degraded: DegradedInfo;
      block: BlockInfo | null;
    }
  | {
      type: "error";
      code: string;
      message: string;
      block?: BlockInfo | null;
      retryAfterSec?: number;
      /** With `question_too_long`: the limit of the policy in force, never the one a page cached. */
      maxQuestionChars?: number;
    }
  | {
      type: "meta";
      contextLimited?: boolean;
      replayed?: boolean;
      threadId: string;
      threadTitle: string;
      generatedTitle: null | string;
      userMessageId: string;
      assistantMessageId: string;
      runId: string;
      tier: Tier;
      model: ModelId;
      degraded: DegradedInfo;
    }
  | {
      type: "step";
      steps: ChatStep[];
    }
  | { type: "title"; threadId: string; title: string };
