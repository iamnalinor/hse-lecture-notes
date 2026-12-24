import type { TrackedD1 } from "../db";
import type { Env, LlmProvider } from "../types";

import { sha256Hex } from "../crypto";
import { isNonEmpty } from "../text";
import { CodexResponsesProvider } from "./codex-provider";
import { OpenAIResponsesProvider } from "./openai-provider";

/**
A route names an alias; its URL and key both come from the secret. With the URL in D1, anyone
able to write the policy could send the key to their own server.
*/
function readConnection(env: Pick<Env, "LLM_CONNECTIONS">, name: string) {
  let connections: null | Record<string, unknown>;
  try {
    const raw = env.LLM_CONNECTIONS;
    connections = JSON.parse(isNonEmpty(raw) ? raw : "{}") as null | Record<string, unknown>;
  } catch {
    throw new Error("Invalid LLM connection configuration");
  }
  const connection =
    connections !== null && typeof connections === "object" && Object.hasOwn(connections, name)
      ? connections[name]
      : null;
  if (
    connection === null ||
    typeof connection !== "object" ||
    !("baseUrl" in connection) ||
    typeof connection.baseUrl !== "string" ||
    !isNonEmpty(connection.baseUrl.trim()) ||
    !("apiKey" in connection) ||
    typeof connection.apiKey !== "string" ||
    !isNonEmpty(connection.apiKey.trim())
  ) {
    throw new Error("Configured LLM connection is unavailable");
  }
  return { OPENAI_BASE_URL: connection.baseUrl.trim(), OPENAI_API_KEY: connection.apiKey };
}

type Endpoint =
  | { kind: "codex" }
  | {
      kind: "openai";
      connection: null | string;
      env: Pick<Env, "OPENAI_API_KEY" | "OPENAI_BASE_URL">;
    };

function resolveEndpoint(
  env: Pick<Env, "LLM_CONNECTIONS" | "LLM_PROVIDER" | "OPENAI_API_KEY" | "OPENAI_BASE_URL">,
  connection?: string,
): Endpoint {
  if (isNonEmpty(connection)) {
    return { kind: "openai", connection, env: readConnection(env, connection) };
  }
  const configured = env.LLM_PROVIDER?.trim();
  const provider = isNonEmpty(configured) ? configured : "codex";
  if (provider === "codex") {
    return { kind: "codex" };
  }
  if (provider === "openai") {
    return { kind: "openai", connection: null, env };
  }
  throw new Error("LLM_PROVIDER must be codex or openai");
}

/** Replayed reasoning is opaque to everyone but the endpoint and key that produced it. */
export async function llmProviderIdentity(
  env: Pick<Env, "LLM_CONNECTIONS" | "LLM_PROVIDER" | "OPENAI_BASE_URL">,
  connection?: string,
): Promise<string> {
  const endpoint = resolveEndpoint(env, connection);
  if (endpoint.kind === "codex") {
    return "codex";
  }
  const baseUrl = endpoint.env.OPENAI_BASE_URL?.trim() ?? "";
  return `openai:${await sha256Hex(JSON.stringify([endpoint.connection, baseUrl]))}`;
}

export function createLlmProvider(env: Env, db: TrackedD1, connection?: string): LlmProvider {
  const endpoint = resolveEndpoint(env, connection);
  return endpoint.kind === "codex"
    ? new CodexResponsesProvider(env, db)
    : new OpenAIResponsesProvider(endpoint.env);
}
