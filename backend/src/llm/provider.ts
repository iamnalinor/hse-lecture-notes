import type { Env, LlmProvider } from "../types";

import { sha256Hex } from "../crypto";
import { isNonEmpty } from "../text";
import { AnthropicMessagesProvider } from "./anthropic-provider";
import { LlmConfigError } from "./errors";
import { OpenAIResponsesProvider } from "./openai-provider";

type Protocol = "anthropic" | "openai";

type Endpoint = {
  protocol: Protocol;
  /** The alias of `LLM_CONNECTIONS`, or null for the provider named by `LLM_PROVIDER`. */
  connection: null | string;
  apiKey: string | undefined;
  baseUrl: string | undefined;
};

type EndpointEnv = Pick<
  Env,
  | "ANTHROPIC_API_KEY"
  | "ANTHROPIC_BASE_URL"
  | "LLM_CONNECTIONS"
  | "LLM_PROVIDER"
  | "OPENAI_API_KEY"
  | "OPENAI_BASE_URL"
>;

const isProtocol = (value: unknown): value is Protocol =>
  value === "anthropic" || value === "openai";

/** The provider selected by `LLM_PROVIDER`; OpenAI when it is unset. */
function defaultProtocol(env: Pick<Env, "LLM_PROVIDER">): Protocol {
  const configured = env.LLM_PROVIDER?.trim();
  if (!isNonEmpty(configured)) {
    return "openai";
  }
  if (!isProtocol(configured)) {
    throw new LlmConfigError("LLM_PROVIDER must be openai or anthropic");
  }
  return configured;
}

/**
A route names an alias; its URL and key both come from the secret. With the URL in D1, anyone
able to write the policy could send the key to their own server.
*/
function readConnection(env: Pick<Env, "LLM_CONNECTIONS">, name: string): Endpoint {
  let connections: null | Record<string, unknown>;
  try {
    const raw = env.LLM_CONNECTIONS;
    connections = JSON.parse(isNonEmpty(raw) ? raw : "{}") as null | Record<string, unknown>;
  } catch {
    throw new LlmConfigError("Invalid LLM connection configuration");
  }
  const connection =
    connections !== null && typeof connections === "object" && Object.hasOwn(connections, name)
      ? (connections[name] as null | Partial<Record<"apiKey" | "baseUrl" | "protocol", unknown>>)
      : null;
  const { apiKey, baseUrl, protocol = "openai" } = connection ?? {};
  if (
    typeof baseUrl !== "string" ||
    typeof apiKey !== "string" ||
    !isProtocol(protocol) ||
    !isNonEmpty(baseUrl.trim()) ||
    !isNonEmpty(apiKey.trim())
  ) {
    throw new LlmConfigError("Configured LLM connection is unavailable");
  }
  return { protocol, connection: name, apiKey, baseUrl: baseUrl.trim() };
}

function resolveEndpoint(env: EndpointEnv, connection?: string): Endpoint {
  if (isNonEmpty(connection)) {
    return readConnection(env, connection);
  }
  const protocol = defaultProtocol(env);
  return protocol === "anthropic"
    ? {
        protocol,
        connection: null,
        apiKey: env.ANTHROPIC_API_KEY,
        baseUrl: env.ANTHROPIC_BASE_URL,
      }
    : { protocol, connection: null, apiKey: env.OPENAI_API_KEY, baseUrl: env.OPENAI_BASE_URL };
}

/** Replayed reasoning is opaque to everyone but the endpoint that produced it. A rotated key keeps the identity. */
export async function llmProviderIdentity(env: EndpointEnv, connection?: string): Promise<string> {
  const endpoint = resolveEndpoint(env, connection);
  const baseUrl = endpoint.baseUrl?.trim() ?? "";
  return `${endpoint.protocol}:${await sha256Hex(JSON.stringify([endpoint.connection, baseUrl]))}`;
}

export function createLlmProvider(env: EndpointEnv, connection?: string): LlmProvider {
  const { protocol, apiKey, baseUrl } = resolveEndpoint(env, connection);
  return protocol === "anthropic"
    ? new AnthropicMessagesProvider({ ANTHROPIC_API_KEY: apiKey, ANTHROPIC_BASE_URL: baseUrl })
    : new OpenAIResponsesProvider({ OPENAI_API_KEY: apiKey, OPENAI_BASE_URL: baseUrl });
}
