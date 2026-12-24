import type { Env, FetchLike, LlmProvider, LlmRoundRequest, LlmRoundResult } from "../types";

import { settled } from "../promises";
import { isNonEmpty } from "../text";
import {
  LlmUpstreamError,
  parseResponsesSseStream,
  type UpstreamDiagnostics,
} from "./responses-stream";

type OpenAIEnv = Pick<Env, "OPENAI_API_KEY" | "OPENAI_BASE_URL">;

const MAX_DIAGNOSTIC_BODY_CHARS = 1000;
// Rate-limit and request-id headers say which limit was hit and let the provider trace the request.
const DIAGNOSTIC_HEADER =
  /^(?:retry-after|x-ratelimit-|anthropic-ratelimit-|x-request-id$|request-id$)/u;

/** Reads at most `limit` characters of a body and cancels the rest, which may never end. */
async function readPrefix(body: null | ReadableStream<Uint8Array>, limit: number): Promise<string> {
  if (body === null) {
    return "";
  }
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let text = "";
  try {
    while (text.length < limit) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      text += decoder.decode(value, { stream: true });
    }
  } catch {
    // A broken error body still leaves the status and headers to report.
  } finally {
    await settled(reader.cancel());
  }
  return text;
}

/** Keeps the start of an error response and its limit headers, with the API key masked. */
async function readDiagnostics(response: Response, apiKey: string): Promise<UpstreamDiagnostics> {
  const headers = Object.fromEntries(
    [...response.headers].filter(([name]) => DIAGNOSTIC_HEADER.test(name)),
  );
  // Read past the limit by the key's length so a key cut at the boundary is still masked.
  const raw = await readPrefix(response.body, MAX_DIAGNOSTIC_BODY_CHARS + apiKey.length);
  const body = raw.replaceAll(apiKey, "***").slice(0, MAX_DIAGNOSTIC_BODY_CHARS);
  return { headers, ...(isNonEmpty(body) && { body }) };
}

function failureCode(status: number): string {
  return status === 429 ? "openai_rate_limited" : "openai_upstream_error";
}

/** Standard Responses API with API-key auth; independent of Codex OAuth and proxy. */
export class OpenAIResponsesProvider implements LlmProvider {
  private readonly apiKey: string;
  private readonly responsesUrl: string;
  private readonly fetchImpl: FetchLike;

  constructor(env: OpenAIEnv, options: { fetchImpl?: FetchLike } = {}) {
    this.apiKey = env.OPENAI_API_KEY?.trim() ?? "";
    if (!isNonEmpty(this.apiKey)) {
      throw new Error("OPENAI_API_KEY is required when LLM_PROVIDER=openai");
    }
    const configuredUrl = env.OPENAI_BASE_URL?.trim();
    const baseUrl = isNonEmpty(configuredUrl) ? configuredUrl : "https://api.openai.com/v1";
    let parsed: URL;
    try {
      parsed = new URL(baseUrl);
    } catch {
      throw new Error("OPENAI_BASE_URL must be an absolute HTTP(S) URL");
    }
    if (
      /[?#]/.test(baseUrl) ||
      !["https:", "http:"].includes(parsed.protocol) ||
      isNonEmpty(parsed.search) ||
      isNonEmpty(parsed.hash) ||
      isNonEmpty(parsed.username) ||
      isNonEmpty(parsed.password)
    ) {
      throw new Error(
        "OPENAI_BASE_URL must be an HTTP(S) URL without credentials, query or fragment",
      );
    }
    const isLoopback = ["localhost", "127.0.0.1", "[::1]"].includes(parsed.hostname);
    if (!isLoopback && parsed.protocol === "http:") {
      throw new Error("OPENAI_BASE_URL must use HTTPS except for loopback hosts");
    }
    // eslint-disable-next-line sonarjs/super-linear-regex -- the URL comes from our own configuration
    this.responsesUrl = `${parsed.href.replace(/\/+$/, "")}/responses`;
    this.fetchImpl =
      options.fetchImpl ?? (async (input, init) => await globalThis.fetch(input, init));
  }

  async runRound(req: LlmRoundRequest): Promise<LlmRoundResult> {
    req.signal.throwIfAborted();
    const localAbort = new AbortController();
    const onAbort = () => {
      localAbort.abort(req.signal.reason);
    };
    req.signal.addEventListener("abort", onAbort, { once: true });
    try {
      const response = await this.fetchImpl(this.responsesUrl, {
        method: "POST",
        redirect: "manual",
        headers: {
          Authorization: `Bearer ${this.apiKey}`,
          "Content-Type": "application/json",
          Accept: "text/event-stream",
        },
        body: JSON.stringify({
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
        }),
        signal: localAbort.signal,
      });
      if (!response.ok) {
        const diagnostics = await readDiagnostics(response, this.apiKey);
        const isQuota =
          response.status === 429 && (diagnostics.body ?? "").includes("insufficient_quota");
        throw new LlmUpstreamError(
          response.status,
          isQuota ? "openai_insufficient_quota" : failureCode(response.status),
          `OpenAI API HTTP ${response.status}`,
          diagnostics,
        );
      }
      if (response.body === null) {
        throw new LlmUpstreamError(502, "openai_empty_body", "OpenAI API returned empty stream");
      }
      // Never replay a possibly billable request automatically after an HTTP/stream failure.
      return await parseResponsesSseStream(
        response.body as ReadableStream<Uint8Array>,
        req.maxResponseChars,
        req.onDelta,
        () => {
          localAbort.abort("max_response_chars");
        },
        "openai",
        { enforceProtocol: req.toolChoice !== undefined, hideText: req.hideText },
      );
    } finally {
      req.signal.removeEventListener("abort", onAbort);
    }
  }
}
