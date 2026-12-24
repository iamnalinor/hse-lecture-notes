import type { TrackedD1 } from "../db";
import type { Env, FetchLike, LlmProvider, LlmRoundRequest, LlmRoundResult } from "../types";

import { settled } from "../promises";
import { isNonEmpty } from "../text";
import { type CodexCredentialsPayload, getValidCodexCredentials } from "./codex-auth";
import {
  LlmUpstreamError as CodexUpstreamError,
  parseResponsesSseStream as parseCodexSseStream,
} from "./responses-stream";
import { fetchViaProxy, ProxyConnectError, ResponseEofError } from "./socks5-fetch";

const directFetch: FetchLike = async (input, init) => await globalThis.fetch(input, init);

export class CodexResponsesProvider implements LlmProvider {
  private readonly env: Pick<
    Env,
    | "CODEX_CREDENTIALS_ENCRYPTION_KEY"
    | "CODEX_OAUTH_CLIENT_ID"
    | "CODEX_PROXY_URL"
    | "CODEX_RESPONSES_URL"
    | "CODEX_TOKEN_URL"
    | "OWNER_TELEGRAM_ID"
    | "TELEGRAM_BOT_TOKEN"
  >;
  private readonly db: TrackedD1;
  private readonly fetchImpl: FetchLike;
  private readonly authFetchImpl: FetchLike;
  private readonly getCredentialsImpl?: (
    shouldForceRefresh: boolean,
  ) => Promise<CodexCredentialsPayload>;

  constructor(
    env: Pick<
      Env,
      | "CODEX_CREDENTIALS_ENCRYPTION_KEY"
      | "CODEX_OAUTH_CLIENT_ID"
      | "CODEX_PROXY_URL"
      | "CODEX_RESPONSES_URL"
      | "CODEX_TOKEN_URL"
      | "OWNER_TELEGRAM_ID"
      | "TELEGRAM_BOT_TOKEN"
    >,
    db: TrackedD1,
    options: {
      fetchImpl?: FetchLike;
      getCredentialsImpl?: (shouldForceRefresh: boolean) => Promise<CodexCredentialsPayload>;
    } = {},
  ) {
    this.env = env;
    this.db = db;
    const proxyUrl = env.CODEX_PROXY_URL?.trim();
    this.authFetchImpl = options.fetchImpl ?? directFetch;
    this.fetchImpl =
      options.fetchImpl ??
      (isNonEmpty(proxyUrl)
        ? async (input, init) => await fetchViaProxy(proxyUrl, input, init)
        : directFetch);
    this.getCredentialsImpl = options.getCredentialsImpl;
  }

  private async loadCreds(shouldForceRefresh: boolean): Promise<CodexCredentialsPayload> {
    if (this.getCredentialsImpl !== undefined) {
      return await this.getCredentialsImpl(shouldForceRefresh);
    }
    return await getValidCodexCredentials(this.env, this.db, {
      forceRefresh: shouldForceRefresh,
      fetchImpl: this.authFetchImpl,
    });
  }

  async runRound(req: LlmRoundRequest): Promise<LlmRoundResult> {
    let creds = await this.loadCreds(false);

    const roundKey = crypto.randomUUID();
    let hasRetriedTransport = false;
    let hasRefreshedAuth = false;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      req.signal.throwIfAborted();
      const localAbort = new AbortController();
      const onParentAbort = () => {
        localAbort.abort(req.signal.reason);
      };
      if (req.signal.aborted) {
        localAbort.abort(req.signal.reason);
      } else {
        req.signal.addEventListener("abort", onParentAbort, { once: true });
      }

      try {
        // IMPORTANT: never send `max_output_tokens` to chatgpt.com/backend-api/codex/responses
        const payload = {
          model: req.model,
          reasoning: { effort: req.effort },
          instructions: req.instructions,
          input: req.input,
          tools: req.tools,
          parallel_tool_calls: req.parallelToolCalls ?? true,
          ...(req.toolChoice !== undefined && { tool_choice: req.toolChoice }),
          ...(isNonEmpty(req.promptCacheKey) && { prompt_cache_key: req.promptCacheKey }),
          include: ["reasoning.encrypted_content"],
          store: false,
          stream: true,
        };

        const headers: Record<string, string> = {
          Authorization: `Bearer ${creds.accessToken}`,
          "Idempotency-Key": roundKey,
          "Content-Type": "application/json",
          Accept: "text/event-stream",
          "User-Agent": "codex_cli_rs/0.114.0 (Linux; x86_64)",
          originator: "codex_cli_rs",
        };
        if (isNonEmpty(creds.accountId)) {
          headers["ChatGPT-Account-Id"] = creds.accountId;
        }

        const resp = await this.fetchImpl(this.env.CODEX_RESPONSES_URL, {
          method: "POST",
          redirect: "manual",
          headers,
          body: JSON.stringify(payload),
          signal: localAbort.signal,
        });

        if (!hasRefreshedAuth && resp.status === 401 && attempt < 2) {
          hasRefreshedAuth = true;
          await settled(resp.body?.cancel());
          creds = await this.loadCreds(true);
          continue;
        }

        if (!resp.ok) {
          await settled(resp.body?.cancel());
          throw new CodexUpstreamError(
            resp.status,
            resp.status === 429 ? "codex_rate_limited" : "codex_upstream_error",
            `Codex API HTTP ${resp.status}`,
          );
        }

        if (resp.body === null) {
          throw new CodexUpstreamError(502, "codex_empty_body", "Codex API returned empty stream");
        }

        return await parseCodexSseStream(
          resp.body as ReadableStream<Uint8Array>,
          req.maxResponseChars,
          req.onDelta,
          () => {
            localAbort.abort("max_response_chars");
          },
          "codex",
          { enforceProtocol: req.toolChoice !== undefined, hideText: req.hideText },
        );
      } catch (error) {
        const isProxyFailure =
          error instanceof ProxyConnectError &&
          (error.reply === null || [1, 2, 3, 4, 5, 6].includes(error.reply));
        const isUnconfirmed = error instanceof ResponseEofError && error.stage !== "body";
        if (
          hasRetriedTransport ||
          (!isProxyFailure && !isUnconfirmed) ||
          req.signal.aborted ||
          attempt >= 2
        ) {
          throw error;
        }
        hasRetriedTransport = true;
        if (isUnconfirmed) {
          req.onUnconfirmedRetry?.();
        }
        // eslint-disable-next-line sonarjs/pseudo-random -- retry jitter, not a secret
        await new Promise((resolve) => setTimeout(resolve, 800 + Math.random() * 400));
      } finally {
        req.signal.removeEventListener("abort", onParentAbort);
      }
    }

    throw new CodexUpstreamError(401, "codex_unauthorized", "Codex API rejected refreshed token");
  }
}

export {
  LlmUpstreamError as CodexUpstreamError,
  parseResponsesSseStream as parseCodexSseStream,
} from "./responses-stream";
