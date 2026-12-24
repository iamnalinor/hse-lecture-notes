import { describe, expect, test } from "bun:test";

import { TrackedD1 } from "../../src/db";
import { defined } from "../../src/defined";
import { CodexResponsesProvider, parseCodexSseStream } from "../../src/llm/codex-provider";
import { OpenAIResponsesProvider } from "../../src/llm/openai-provider";
import { ProxyConnectError, ResponseEofError } from "../../src/llm/socks5-fetch";
import { resolveModelRoute } from "../../src/pricing";
import { loadPolicy } from "../../src/quotas/policy";
import { isNonEmpty } from "../../src/text";
import { answering } from "../support/async";
import { SqliteD1Shim } from "../support/d1";
import { makeTestEnv } from "../support/env";

function makeSseStream(chunks: string[]): ReadableStream<Uint8Array> {
  const enc = new TextEncoder();
  return new ReadableStream({
    start(controller) {
      for (const c of chunks) {
        controller.enqueue(enc.encode(c));
      }
      controller.close();
    },
  });
}

describe("CodexResponsesProvider", () => {
  test("parses chunk-split SSE, preserves reasoning & function_call items, requires response.completed", async () => {
    const deltas: string[] = [];
    const sse = makeSseStream([
      'data: {"type":"response.output_text.del',
      'ta","delta":"Привет, "}\n\n',
      'data: {"type":"response.output_text.delta","delta":"мир!"}\n',
      'data: {"type":"response.completed","response":{"status":"completed","output":[{"type":"reasoning","id":"rs_1","encrypted_content":"enc"},{"type":"function_call","call_id":"call_1","name":"read_block","arguments":"{\\"id\\":\\"thm:1\\"}"}],"usage":{"input_tokens":1000,"output_tokens":200,"input_tokens_details":{"cached_tokens":400,"cache_creation_input_tokens":100}}}}\n\n',
    ]);

    const res = await parseCodexSseStream(sse, 24_000, (d) => {
      deltas.push(d);
    });
    expect(res.completed).toBe(true);
    expect(deltas.join("")).toBe("Привет, мир!");
    expect(res.outputItems.map((i) => i.type)).toEqual(["reasoning", "function_call"]);
    expect(res.functionCalls).toEqual([
      { id: undefined, callId: "call_1", name: "read_block", arguments: '{"id":"thm:1"}' },
    ]);
    expect(res.usage).toEqual({
      inputTokens: 1000,
      cachedTokens: 400,
      cacheWriteTokens: 100,
      outputTokens: 200,
    });
  });

  test("marks completed=false when SSE stream ends prematurely without response.completed", async () => {
    const sse = makeSseStream(['data: {"type":"response.output_text.delta","delta":"Обрыв"}\n']);
    const res = await parseCodexSseStream(sse, 24_000, () => undefined);
    expect(res.completed).toBe(false);
    expect(res.usage).toBeNull();
  });

  test.each(["high", "low"] as const)(
    "sends the configured reasoning effort for %s without max_output_tokens",
    async (bucket) => {
      await Promise.resolve();
      const shim = new SqliteD1Shim();
      const db = new TrackedD1(shim.asD1());
      const env = makeTestEnv(shim.asD1());
      let sentBody: null | Record<string, unknown> = null;
      let sentHeaders: Record<string, string> = {};

      const provider = new CodexResponsesProvider(env, db, {
        getCredentialsImpl: answering(() => ({
          accessToken: "tok_123",
          refreshToken: "rt_123",
          accountId: "acc_999",
          expiresAt: Date.now() + 3_600_000,
        })),
        fetchImpl: answering((_url, init) => {
          sentBody = JSON.parse(init?.body as string) as Record<string, unknown>;
          sentHeaders = (init?.headers ?? {}) as Record<string, string>;
          return new Response(
            makeSseStream([
              'data: {"type":"response.output_text.delta","delta":"OK"}\n',
              'data: {"type":"response.completed","response":{"status":"completed","output":[],"usage":{"input_tokens":10,"output_tokens":5}}}\n',
            ]),
            { status: 200, headers: { "Content-Type": "text/event-stream" } },
          );
        }),
      });

      const { model, effort } = resolveModelRoute((await loadPolicy(db)).buckets[bucket]);
      const { buckets } = await loadPolicy(db);
      const route = resolveModelRoute(buckets.low);
      const out = await provider.runRound({
        model,
        effort,
        instructions: "sys",
        input: [],
        tools: [],
        maxResponseChars: 24_000,
        signal: new AbortController().signal,
        onDelta: () => undefined,
      });

      expect(out.completed).toBe(true);
      expect(sentBody).not.toBeNull();
      expect("max_output_tokens" in defined<Record<string, unknown>>(sentBody)).toBe(false);
      expect(defined<Record<string, unknown>>(sentBody).model).toBe(
        bucket === "high" ? "gpt-6.1-terra" : "gpt-6-luna",
      );
      expect(defined<Record<string, unknown>>(sentBody).reasoning).toEqual({
        effort: bucket === "high" ? "medium" : "low",
      });
      expect(sentHeaders["ChatGPT-Account-Id"]).toBe("acc_999");
      expect(sentHeaders.originator).toBe("codex_cli_rs");
    },
  );

  test.each([
    [5, true, 2],
    [5, false, 2],
    [2, false, 2],
    ["eof", false, 2],
    ["eof", true, 2],
  ] as const)(
    "bounds proxy retries (reply=%s, recovers=%s)",
    async (reply, recovers, expectedAttempts) => {
      await Promise.resolve();
      const shim = new SqliteD1Shim();
      const db = new TrackedD1(shim.asD1());
      let attempts = 0;
      const error =
        reply === "eof" ? new ResponseEofError("headers") : new ProxyConnectError(reply);
      const provider = new CodexResponsesProvider(makeTestEnv(shim.asD1()), db, {
        getCredentialsImpl: answering(() => ({
          accessToken: "token",
          refreshToken: "",
          accountId: "",
          expiresAt: 0,
        })),
        fetchImpl: answering(() => {
          attempts++;
          if (attempts === 1 || !recovers) {
            throw error;
          }
          return new Response(
            makeSseStream([
              'data: {"type":"response.completed","response":{"status":"completed","output":[]}}\n',
            ]),
          );
        }),
      });
      const { buckets } = await loadPolicy(db);
      const route = resolveModelRoute(buckets.low);
      const result = provider.runRound({
        ...route,
        instructions: "",
        tools: [],
        input: [],
        maxResponseChars: 50,
        signal: new AbortController().signal,
        onDelta: () => undefined,
      });
      if (recovers) {
        expect((await result).completed).toBe(true);
      } else {
        await expect(result).rejects.toBe(error);
      }
      expect(attempts).toBe(expectedAttempts);
    },
  );

  test.each([
    ["", 2],
    ["response.created", 1],
    ["response.in_progress", 1],
    ["response.output_item.added", 1],
  ] as const)(
    "only retries an interrupted stream without a response event (%s)",
    async (event, expectedAttempts) => {
      await Promise.resolve();
      const shim = new SqliteD1Shim();
      const db = new TrackedD1(shim.asD1());
      const keys: (null | string)[] = [];
      const provider = new CodexResponsesProvider(makeTestEnv(shim.asD1()), db, {
        getCredentialsImpl: answering(() => ({
          accessToken: "token",
          refreshToken: "",
          accountId: "",
          expiresAt: 0,
        })),
        fetchImpl: answering((_url, init) => {
          keys.push(new Headers(init?.headers).get("Idempotency-Key"));
          const line = isNonEmpty(event)
            ? `data: ${JSON.stringify({ type: event })}\n`
            : ": keepalive\n";
          return new Response(
            makeSseStream([keys.length === 1 ? line : 'data: {"type":"response.completed"}\n']),
          );
        }),
      });
      const { buckets } = await loadPolicy(db);
      const result = await provider.runRound({
        ...resolveModelRoute(buckets.low),
        instructions: "",
        input: [],
        tools: [],
        maxResponseChars: 50,
        signal: new AbortController().signal,
        onDelta: () => undefined,
      });
      expect(keys).toHaveLength(expectedAttempts);
      expect(keys[0]).toBeTruthy();
      expect(new Set(keys).size).toBe(1);
      expect(result.completed).toBe(event === "");
    },
  );

  test("model requests reject redirects at the configured endpoint", async () => {
    await Promise.resolve();
    const shim = new SqliteD1Shim();
    const db = new TrackedD1(shim.asD1());
    const modes: RequestInit["redirect"][] = [];
    const fetchImpl = async (_input: RequestInfo | URL, init?: RequestInit) => {
      await Promise.resolve();
      modes.push(init?.redirect);
      return new Response(null, {
        status: 307,
        headers: { location: "https://redirect.invalid/" },
      });
    };
    const providers = [
      new OpenAIResponsesProvider({ OPENAI_API_KEY: "fixture" }, { fetchImpl }),
      new CodexResponsesProvider(makeTestEnv(shim.asD1()), db, {
        fetchImpl,
        getCredentialsImpl: answering(() => ({
          accessToken: "fixture",
          refreshToken: "",
          expiresAt: 0,
          accountId: "",
        })),
      }),
    ];
    for (const provider of providers) {
      await expect(
        provider.runRound({
          ...resolveModelRoute((await loadPolicy(db)).buckets.low),
          instructions: "",
          input: [],
          tools: [],
          maxResponseChars: 50,
          signal: new AbortController().signal,
          onDelta: () => undefined,
        }),
      ).rejects.toThrow("HTTP 307");
    }
    expect(modes).toEqual(["manual", "manual"]);
  });
});
