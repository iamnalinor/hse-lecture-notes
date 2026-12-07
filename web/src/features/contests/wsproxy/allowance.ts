import type { TurnstileHooks } from "#web/api/chat/widgets.ts";

import { ensureChatAllowance } from "#web/api/chat/access.ts";
import { getChatEnvConfig } from "#web/api/chat/http.ts";

import { providerError } from "./contract.ts";
import { mapHookError } from "./errors.ts";
import { normalizeRelayUrl } from "./url-safety.ts";

// Must match ALLOWANCE_COOKIE_PATH in the API Worker (`backend/src/allowance-cookie.ts`).
export const EJUDGE_RELAY_PATH = "/v1/ejudge/ws/";

const wsSchemeFor = (protocol: string): "ws:" | "wss:" => {
  if (protocol === "https:") {
    return "wss:";
  }
  if (protocol === "http:") {
    return "ws:";
  }
  throw providerError({ kind: "protocol", retryable: false }, "unsupported api protocol", {
    reason: "invalid_relay_url",
  });
};

/**
Converts an HSE API base URL (`https://hse-api.nalinor.dev`) into the clean wsproxy base URL
(`wss://hse-api.nalinor.dev/v1/ejudge/ws/`) without embedding any allowance token in the path.
*/
export const relayBaseUrlFromApi = (apiUrl: string): string => {
  const trimmed = apiUrl.trim();
  if (trimmed === "") {
    throw providerError({ kind: "protocol", retryable: false }, "missing api url", {
      reason: "relay_not_configured",
    });
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw providerError({ kind: "protocol", retryable: false }, "invalid api url", {
      reason: "invalid_relay_url",
    });
  }
  const scheme = wsSchemeFor(parsed.protocol);
  return normalizeRelayUrl(`${scheme}//${parsed.host}${EJUDGE_RELAY_PATH}`);
};

export type HseRelayAuthorizerOptions = {
  readonly hooks: TurnstileHooks;
  readonly apiUrl?: string;
  readonly onChecking?: () => void;
};

/**
Authorizes relay upgrades through the existing `/v1/allowance` endpoint (`credentials: "include"`),
which plants the first-party `HttpOnly` `hse_allowance` cookie on `/v1/ejudge/ws`.
*/
export const createHseRelayUrlResolver = (
  options: HseRelayAuthorizerOptions,
): ((signal?: AbortSignal) => Promise<string>) => {
  const configuredApiUrl = getChatEnvConfig().apiUrl;
  const resolvedApiUrl = options.apiUrl ?? configuredApiUrl;
  const relayUrl = relayBaseUrlFromApi(resolvedApiUrl);
  const apiOrigin = new URL(resolvedApiUrl).origin;
  const configuredOrigin = URL.canParse(configuredApiUrl) ? new URL(configuredApiUrl).origin : null;
  const isUseAlternateApi = apiOrigin !== configuredOrigin;
  return async (signal?: AbortSignal): Promise<string> => {
    try {
      await ensureChatAllowance(options.hooks, {
        ...(isUseAlternateApi && { apiOrigin }),
        ...(signal !== undefined && { signal }),
        ...(options.onChecking !== undefined && { onChecking: options.onChecking }),
      });
      return relayUrl;
    } catch (error) {
      throw mapHookError(error, signal);
    }
  };
};
