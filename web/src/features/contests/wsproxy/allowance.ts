import type { TurnstileHooks } from "#web/api/chat/widgets.ts";

import { ensureBrowserAllowance } from "#web/api/chat/access.ts";
import { getChatEnvConfig } from "#web/api/chat/http.ts";

import { providerError } from "./contract.ts";
import { mapHookError } from "./errors.ts";
import { normalizeRelayUrl } from "./url-safety.ts";

// Must match ALLOWANCE_COOKIE_PATH in the API Worker (`backend/src/allowance/cookie.ts`).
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

export type RelayAccess = {
  readonly url: string;
  readonly recover?: (signal: AbortSignal) => Promise<boolean>;
};

// Upgrade failures are opaque to JS. Only an explicit refusal on the cookie path is actionable.
const isRelayCookieMissing = async (apiOrigin: string, signal: AbortSignal): Promise<boolean> => {
  try {
    const response = await fetch(`${apiOrigin}${EJUDGE_RELAY_PATH}`, {
      cache: "no-store",
      credentials: "include",
      redirect: "error",
      signal,
    });
    if (response.status !== 401) {
      return false;
    }
    const body: unknown = await response.json();
    return (
      typeof body === "object" &&
      body !== null &&
      "code" in body &&
      body.code === "relay_allowance_required"
    );
  } catch {
    return false;
  }
};

/** Keep the token on the page, scoped to this request. Only the URL reaches libcurl. */
export const createHseRelayAccessResolver = (
  options: HseRelayAuthorizerOptions,
): ((signal?: AbortSignal) => Promise<RelayAccess>) => {
  const configuredApiUrl = getChatEnvConfig().apiUrl;
  const resolvedApiUrl = options.apiUrl ?? configuredApiUrl;
  const url = relayBaseUrlFromApi(resolvedApiUrl);
  const apiOrigin = new URL(resolvedApiUrl).origin;
  const configuredOrigin = URL.canParse(configuredApiUrl) ? new URL(configuredApiUrl).origin : null;
  const scope = apiOrigin === configuredOrigin ? {} : { apiOrigin };
  return async (signal) => {
    const state = { checked: false };
    const access = await ensureBrowserAllowance(options.hooks, {
      ...scope,
      ...(signal !== undefined && { signal }),
      onChecking: () => {
        state.checked = true;
        options.onChecking?.();
      },
    });
    if (state.checked) {
      return { url };
    }
    return {
      url,
      recover: async (recoverySignal) => {
        if (!(await isRelayCookieMissing(apiOrigin, recoverySignal))) {
          return false;
        }
        await ensureBrowserAllowance(options.hooks, {
          ...scope,
          signal: recoverySignal,
          refreshFor: access.allowanceToken,
          ...(options.onChecking !== undefined && { onChecking: options.onChecking }),
        });
        return true;
      },
    };
  };
};

/** URL-only hook for callers managing their own request lifecycle. */
export const createHseRelayUrlResolver = (
  options: HseRelayAuthorizerOptions,
): ((signal?: AbortSignal) => Promise<string>) => {
  const resolve = createHseRelayAccessResolver(options);
  return async (signal) => {
    try {
      const access = await resolve(signal);
      return access.url;
    } catch (error) {
      throw mapHookError(error, signal);
    }
  };
};
