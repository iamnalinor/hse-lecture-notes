import type { Env, FetchLike, LlmProvider, LlmRoundRequest, LlmRoundResult } from "../types";

import { isNonEmpty } from "../text";
import { THINKING_BINDING_BETA, toMessagesBody } from "./anthropic/request";
import { parseMessagesSseStream } from "./anthropic/stream";
import {
  apiBaseUrl,
  defaultFetch,
  streamModelRequest,
  type UpstreamErrorFields,
} from "./api-request";
import { LlmConfigError } from "./errors";

type AnthropicEnv = Pick<Env, "ANTHROPIC_API_KEY" | "ANTHROPIC_BASE_URL">;

const API_VERSION = "2026-10-21";

/** Out of money: a billing error, an empty credit balance or a reached monthly spend cap, each in the error itself. */
function failureCode(status: number, fields: UpstreamErrorFields): string {
  if (
    status === 402 ||
    fields.type === "billing_error" ||
    fields.type === "enforced_spend_limit_reached" ||
    fields.code === "enforced_spend_limit_reached" ||
    (status === 400 && fields.message.startsWith("Your credit balance is too low"))
  ) {
    return "anthropic_insufficient_quota";
  }
  return status === 429 ? "anthropic_rate_limited" : "anthropic_upstream_error";
}

/**
Messages API with API-key auth, for models with adaptive thinking and effort (Claude 4.6 and
later).
*/
export class AnthropicMessagesProvider implements LlmProvider {
  private readonly apiKey: string;
  private readonly messagesUrl: string;
  private readonly fetchImpl: FetchLike;
  readonly serviceCallOrder = "before-answer";

  constructor(env: AnthropicEnv, options: { fetchImpl?: FetchLike } = {}) {
    this.apiKey = env.ANTHROPIC_API_KEY?.trim() ?? "";
    if (!isNonEmpty(this.apiKey)) {
      throw new LlmConfigError("ANTHROPIC_API_KEY is required when LLM_PROVIDER=anthropic");
    }
    const baseUrl = apiBaseUrl(
      "ANTHROPIC_BASE_URL",
      env.ANTHROPIC_BASE_URL,
      "https://api.anthropic.com",
    );
    this.messagesUrl = `${baseUrl}/v1/messages`;
    this.fetchImpl = options.fetchImpl ?? defaultFetch;
  }

  async runRound(req: LlmRoundRequest): Promise<LlmRoundResult> {
    return await streamModelRequest(
      this.fetchImpl,
      {
        label: "Anthropic",
        url: this.messagesUrl,
        apiKey: this.apiKey,
        headers: {
          "x-api-key": this.apiKey,
          "anthropic-version": API_VERSION,
          "anthropic-beta": THINKING_BINDING_BETA,
        },
        body: toMessagesBody(req),
        failureCode,
        emptyBodyCode: "anthropic_empty_body",
        signal: req.signal,
      },
      async (body, abort) =>
        await parseMessagesSseStream(body, {
          maxResponseChars: req.maxResponseChars,
          onDelta: req.onDelta,
          onTruncateAbort: abort,
        }),
    );
  }
}
