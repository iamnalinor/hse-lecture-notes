import type { Env, FetchLike, LlmProvider, LlmRoundRequest, LlmRoundResult } from "../types";

import { isNonEmpty } from "../text";
import {
  apiBaseUrl,
  defaultFetch,
  streamModelRequest,
  type UpstreamErrorFields,
} from "./api-request";
import { LlmConfigError } from "./errors";
import { parseResponsesSseStream } from "./responses-stream";

type OpenAIEnv = Pick<Env, "OPENAI_API_KEY" | "OPENAI_BASE_URL">;

/** Out of money is a `code` of its own; the text of the message is the provider's prose. */
function failureCode(status: number, fields: UpstreamErrorFields): string {
  if (status !== 429) {
    return "openai_upstream_error";
  }
  return fields.code === "insufficient_quota" || fields.type === "insufficient_quota"
    ? "openai_insufficient_quota"
    : "openai_rate_limited";
}

/** Standard Responses API with API-key auth. */
export class OpenAIResponsesProvider implements LlmProvider {
  private readonly apiKey: string;
  private readonly responsesUrl: string;
  private readonly fetchImpl: FetchLike;

  constructor(env: OpenAIEnv, options: { fetchImpl?: FetchLike } = {}) {
    this.apiKey = env.OPENAI_API_KEY?.trim() ?? "";
    if (!isNonEmpty(this.apiKey)) {
      throw new LlmConfigError("OPENAI_API_KEY is required when LLM_PROVIDER=openai");
    }
    const baseUrl = apiBaseUrl("OPENAI_BASE_URL", env.OPENAI_BASE_URL, "https://api.openai.com/v1");
    this.responsesUrl = `${baseUrl}/responses`;
    this.fetchImpl = options.fetchImpl ?? defaultFetch;
  }

  async runRound(req: LlmRoundRequest): Promise<LlmRoundResult> {
    return await streamModelRequest(
      this.fetchImpl,
      {
        label: "OpenAI",
        url: this.responsesUrl,
        apiKey: this.apiKey,
        headers: { Authorization: `Bearer ${this.apiKey}` },
        body: {
          model: req.model,
          reasoning: { effort: req.effort },
          instructions: req.instructions,
          input: req.input,
          // Existing tools have optional parameters; keep their semantics in Responses.
          tools: req.tools.map((tool) => ({ ...tool, strict: tool.strict ?? false })),
          ...(req.toolChoice !== undefined && { tool_choice: req.toolChoice }),
          parallel_tool_calls: req.parallelToolCalls ?? true,
          ...(isNonEmpty(req.promptCacheKey) && { prompt_cache_key: req.promptCacheKey }),
          store: false,
          stream: true,
          include: ["reasoning.encrypted_content"],
        },
        failureCode,
        emptyBodyCode: "openai_empty_body",
        signal: req.signal,
      },
      async (body, abort) =>
        await parseResponsesSseStream(body, req.maxResponseChars, req.onDelta, abort, {
          enforceProtocol: req.toolChoice !== undefined,
        }),
    );
  }
}
