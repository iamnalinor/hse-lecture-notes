import { CodexResponsesProvider } from "./codex-provider";
import { sha256Hex } from "../crypto";
import type { TrackedD1 } from "../db";
import { OpenAIResponsesProvider } from "./openai-provider";
import type { Env, LlmProvider } from "../types";

function readConnection(env: Pick<Env, "LLM_CONNECTIONS">, name: string) {
  let connections: Record<string, unknown> | null;
  try {
    connections = JSON.parse(env.LLM_CONNECTIONS || "{}");
  } catch {
    throw new Error("Invalid LLM connection configuration");
  }
  const connection =
    connections && typeof connections === "object" && Object.hasOwn(connections, name)
      ? connections[name]
      : null;
  if (
    !connection ||
    typeof connection !== "object" ||
    !("baseUrl" in connection) ||
    typeof connection.baseUrl !== "string" ||
    !connection.baseUrl.trim() ||
    !("apiKey" in connection) ||
    typeof connection.apiKey !== "string" ||
    !connection.apiKey.trim()
  )
    throw new Error("Configured LLM connection is unavailable");
  return { OPENAI_BASE_URL: connection.baseUrl.trim(), OPENAI_API_KEY: connection.apiKey };
}

export async function llmProviderIdentity(
  env: Pick<Env, "LLM_PROVIDER" | "LLM_CONNECTIONS">,
  connection?: string,
): Promise<string> {
  if (!connection) return env.LLM_PROVIDER?.trim() === "openai" ? "openai" : "codex";
  const { OPENAI_BASE_URL } = readConnection(env, connection);
  return "openai:" + (await sha256Hex(JSON.stringify([connection, OPENAI_BASE_URL])));
}

export function createLlmProvider(env: Env, db: TrackedD1, connection?: string): LlmProvider {
  if (connection) return new OpenAIResponsesProvider(readConnection(env, connection));
  const provider = env.LLM_PROVIDER?.trim() || "codex";
  if (provider === "codex") return new CodexResponsesProvider(env, db);
  if (provider === "openai") return new OpenAIResponsesProvider(env);
  throw new Error("LLM_PROVIDER must be codex or openai");
}
