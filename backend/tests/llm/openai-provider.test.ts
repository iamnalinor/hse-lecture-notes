import { describe, expect, spyOn, test } from "bun:test";

import type { Env } from "../../src/types";

import { sha256Hex } from "../../src/crypto";
import { AnthropicMessagesProvider } from "../../src/llm/anthropic-provider";
import { OpenAIResponsesProvider } from "../../src/llm/openai-provider";
import { createLlmProvider, llmProviderIdentity } from "../../src/llm/provider";
import { answering, rejection } from "../support/async";

const identity = async (env: Partial<Env>, connection?: string) =>
  await llmProviderIdentity({ LLM_PROVIDER: "openai", ...env }, connection);

describe("provider selection", () => {
  test.each([undefined, "", "openai"])("OpenAI by default (%s)", (value) => {
    expect(createLlmProvider({ LLM_PROVIDER: value, OPENAI_API_KEY: "key" })).toBeInstanceOf(
      OpenAIResponsesProvider,
    );
  });
  test("env switches to Anthropic", () => {
    expect(
      createLlmProvider({ LLM_PROVIDER: "anthropic", ANTHROPIC_API_KEY: "key" }),
    ).toBeInstanceOf(AnthropicMessagesProvider);
  });
  test.each(["typo", "codex"])("unknown provider is rejected (%s)", (value) => {
    expect(() => createLlmProvider({ LLM_PROVIDER: value })).toThrow("LLM_PROVIDER");
  });
  test("a connection names its protocol, OpenAI when it does not", () => {
    const entry = { baseUrl: "https://a.example", apiKey: "key" };
    const env = {
      LLM_CONNECTIONS: JSON.stringify({
        plain: entry,
        claude: { ...entry, protocol: "anthropic" },
        wrong: { ...entry, protocol: "other" },
      }),
    } as Env;
    expect(createLlmProvider(env, "plain")).toBeInstanceOf(OpenAIResponsesProvider);
    expect(createLlmProvider(env, "claude")).toBeInstanceOf(AnthropicMessagesProvider);
    expect(() => createLlmProvider(env, "wrong")).toThrow("LLM connection");
  });
  test("a named connection uses its own URL and key", async () => {
    const env = {
      LLM_PROVIDER: "openai",
      OPENAI_API_KEY: "default-key",
      LLM_CONNECTIONS: JSON.stringify({
        test: { baseUrl: "https://test.example/v1", apiKey: "test-key" },
      }),
    } as Env;
    const fetch = spyOn(globalThis, "fetch").mockResolvedValue(new Response(null, { status: 400 }));
    try {
      await expect(
        createLlmProvider(env, "test").runRound({
          model: "model",
          effort: "medium",
          instructions: "instruction",
          input: [],
          tools: [],
          maxResponseChars: 100,
          signal: new AbortController().signal,
          onDelta: () => undefined,
        }),
      ).rejects.toThrow("HTTP 400");
      expect(fetch.mock.calls[0]?.[0]).toBe("https://test.example/v1/responses");
      expect(new Headers(fetch.mock.calls[0]?.[1]?.headers).get("Authorization")).toBe(
        "Bearer test-key",
      );
      expect(() => createLlmProvider(env, "missing")).toThrow();
    } finally {
      fetch.mockRestore();
    }
  });
  test("the replay identity changes with the endpoint", async () => {
    const connections = (baseUrl: string) =>
      JSON.stringify({ test: { baseUrl, apiKey: "test-key" } });
    // Stored reasoning is replayed only under the same identity, so this value must not drift.
    expect(await identity({})).toBe(`openai:${await sha256Hex(JSON.stringify([null, ""]))}`);
    expect(await identity({ LLM_PROVIDER: "anthropic" })).not.toBe(await identity({}));
    expect(await identity({ OPENAI_BASE_URL: "https://a.example/v1" })).not.toBe(
      await identity({ OPENAI_BASE_URL: "https://b.example/v1" }),
    );
    expect(
      await identity({ LLM_CONNECTIONS: connections("https://a.example/v1") }, "test"),
    ).not.toBe(await identity({ LLM_CONNECTIONS: connections("https://b.example/v1") }, "test"));
    // Two aliases on one URL hold different keys, so their reasoning is not interchangeable.
    const aliases = JSON.stringify({
      first: { baseUrl: "https://a.example/v1", apiKey: "first-key" },
      second: { baseUrl: "https://a.example/v1", apiKey: "second-key" },
    });
    expect(await identity({ LLM_CONNECTIONS: aliases }, "first")).not.toBe(
      await identity({ LLM_CONNECTIONS: aliases }, "second"),
    );
  });
});

describe("OpenAI configuration", () => {
  test.each([undefined, "", " ".repeat(3)])("requires an API key (%s)", (key) => {
    expect(() => new OpenAIResponsesProvider({ OPENAI_API_KEY: key })).toThrow("OPENAI_API_KEY");
  });
  test.each([
    "ftp://gateway.example/v1",
    "invalid",
    "https://gateway.example/v1?key=secret",
    "https://gateway.example/v1#fragment",
    "https://user:password@gateway.example/v1",
  ])("rejects invalid base URL (%s)", (base) => {
    expect(
      () => new OpenAIResponsesProvider({ OPENAI_API_KEY: "test", OPENAI_BASE_URL: base }),
    ).toThrow("OPENAI_BASE_URL");
  });
  test("accepts a custom HTTP base URL for local development", () => {
    expect(
      new OpenAIResponsesProvider({
        OPENAI_API_KEY: "test",
        OPENAI_BASE_URL: "http://localhost:8080/custom/v1/",
      }),
    ).toBeInstanceOf(OpenAIResponsesProvider);
  });
});

test("OpenAI forwards strict topic and parallel choice, hides raw errors", async () => {
  await Promise.resolve();
  const { buildMetadataTools } = await import("../../src/chat/metadata-tools");
  let body: Record<string, unknown> | undefined;
  const provider = new OpenAIResponsesProvider(
    { OPENAI_API_KEY: "fake-key" },
    {
      fetchImpl: answering((_url, init) => {
        body = JSON.parse(init?.body as string) as Record<string, unknown>;
        return new Response("schema set_topic arguments SECRET fake-key", { status: 400 });
      }),
    },
  );
  const error = await rejection(
    provider.runRound({
      model: "m",
      effort: "low",
      instructions: "i",
      input: [],
      tools: buildMetadataTools(),
      toolChoice: { type: "function", name: "set_topic" },
      parallelToolCalls: true,
      promptCacheKey: "hse-chat",
      maxResponseChars: 100,
      signal: new AbortController().signal,
      onDelta: () => undefined,
    }),
  );
  expect(body?.prompt_cache_key).toBe("hse-chat");
  expect(error).toBeInstanceOf(Error);
  expect((error as Error).message).toBe("OpenAI API HTTP 400");
  expect(body?.tool_choice).toEqual({ type: "function", name: "set_topic" });
  expect(body?.parallel_tool_calls).toBe(true);
  expect((body?.tools as { strict: boolean }[])[0]?.strict).toBe(true);
});

test("OpenAI keeps the raw error out of the message but records a redacted diagnostic", async () => {
  await Promise.resolve();
  // eslint-disable-next-line @typescript-eslint/naming-convention -- a class from a dynamic import
  const { LlmUpstreamError } = await import("../../src/llm/errors");
  const provider = new OpenAIResponsesProvider(
    { OPENAI_API_KEY: "fake-key" },
    {
      fetchImpl: answering(
        () =>
          new Response(
            '{"error":{"type":"rate_limit_error","message":"input tokens per minute; key fake-key"}}',
            {
              status: 429,
              headers: {
                "retry-after": "17",
                "x-ratelimit-remaining-tokens": "0",
                "set-cookie": "s=1",
              },
            },
          ),
      ),
    },
  );
  const error = await rejection(
    provider.runRound({
      model: "m",
      effort: "low",
      instructions: "i",
      input: [],
      tools: [],
      parallelToolCalls: true,
      maxResponseChars: 100,
      signal: new AbortController().signal,
      onDelta: () => undefined,
    }),
  );
  expect(error).toBeInstanceOf(LlmUpstreamError);
  const upstream = error as InstanceType<typeof LlmUpstreamError>;
  expect(upstream.message).toBe("OpenAI API HTTP 429");
  expect(upstream.diagnostics?.headers).toEqual({
    "retry-after": "17",
    "x-ratelimit-remaining-tokens": "0",
  });
  expect(upstream.diagnostics?.body).toContain("input tokens per minute");
  expect(upstream.diagnostics?.body).not.toContain("fake-key");
});

test("OpenAI reads only the start of an error body that never ends", async () => {
  await Promise.resolve();
  // eslint-disable-next-line @typescript-eslint/naming-convention -- a class from a dynamic import
  const { LlmUpstreamError } = await import("../../src/llm/errors");
  let wasCancelled = false;
  const endless = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new TextEncoder().encode(`${"x".repeat(3000)} fake-key`));
    },
    cancel() {
      wasCancelled = true;
    },
  });
  const provider = new OpenAIResponsesProvider(
    { OPENAI_API_KEY: "fake-key" },
    {
      fetchImpl: answering(() => new Response(endless, { status: 502 })),
    },
  );
  const error = await rejection(
    provider.runRound({
      model: "m",
      effort: "low",
      instructions: "i",
      input: [],
      tools: [],
      parallelToolCalls: true,
      maxResponseChars: 100,
      signal: new AbortController().signal,
      onDelta: () => undefined,
    }),
  );
  expect(error).toBeInstanceOf(LlmUpstreamError);
  const body = (error as InstanceType<typeof LlmUpstreamError>).diagnostics?.body ?? "";
  expect(body).toHaveLength(1000);
  expect(wasCancelled).toBe(true);
});
