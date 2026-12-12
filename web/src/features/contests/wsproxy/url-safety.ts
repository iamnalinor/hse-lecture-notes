import { providerError } from "./contract.ts";

const ensureTrailingSlash = (value: string): string => (value.endsWith("/") ? value : `${value}/`);

const parseUrlOrThrow = (rawUrl: string, reason: string): URL => {
  try {
    return new URL(rawUrl);
  } catch {
    throw providerError({ kind: "protocol", retryable: false }, "invalid url", { reason });
  }
};

/**
Normalizes a wsproxy base URL for `libcurl.set_websocket`:
requires `ws:` or `wss:`, forbids credentials/query/fragment so secrets never enter URLs or logs,
and guarantees the trailing slash required by libcurl's wsproxy URL builder.
*/
export const normalizeRelayUrl = (rawUrl: string): string => {
  const parsed = parseUrlOrThrow(rawUrl, "invalid_relay_url");
  const hasInvalidScheme = parsed.protocol !== "ws:" && parsed.protocol !== "wss:";
  const hasDisallowedParts =
    parsed.username !== "" || parsed.password !== "" || parsed.search !== "" || parsed.hash !== "";
  if (hasInvalidScheme || hasDisallowedParts) {
    throw providerError({ kind: "protocol", retryable: false }, "disallowed relay url", {
      reason: "invalid_relay_url",
    });
  }
  return ensureTrailingSlash(`${parsed.origin}${parsed.pathname}`);
};

/** Resolves relative asset directories against the current page URL for module workers. */
export const normalizeAssetsBaseUrl = (rawUrl: string, baseHref?: string): string => {
  if (rawUrl.trim() === "") {
    throw providerError({ kind: "protocol", retryable: false }, "empty assets base url", {
      reason: "invalid_assets_url",
    });
  }
  try {
    const resolved =
      baseHref === undefined || baseHref === "" ? new URL(rawUrl) : new URL(rawUrl, baseHref);
    return ensureTrailingSlash(`${resolved.origin}${resolved.pathname}`);
  } catch {
    throw providerError({ kind: "protocol", retryable: false }, "invalid assets base url", {
      reason: "invalid_assets_url",
    });
  }
};

// lvh.me resolves to loopback without libcurl rewriting the Docker relay target to an IP.
const DEV_TARGETS = new Set(["127.0.0.1", "[::1]", "localhost", "lvh.me"]);

/** Require end-to-end TLS even when the relay itself is secure. */
export const parseRequestOrigin = (rawUrl: string): string => {
  const parsed = parseUrlOrThrow(rawUrl, "invalid_request_url");
  const isLocalHttp =
    import.meta.env.DEV && parsed.protocol === "http:" && DEV_TARGETS.has(parsed.hostname);
  if (!isLocalHttp && parsed.protocol !== "https:") {
    throw providerError({ kind: "protocol", retryable: false }, "unsupported request scheme", {
      reason: "invalid_request_url",
    });
  }
  return parsed.origin;
};

/** Strips credentials, query parameters, and fragments before exposing a response URL. */
export const sanitizeHttpUrl = (rawUrl: string, fallbackUrl: string): string => {
  const candidate = rawUrl.trim() === "" ? fallbackUrl : rawUrl;
  try {
    const parsed = new URL(candidate);
    return `${parsed.origin}${parsed.pathname}`;
  } catch {
    const fallback = parseUrlOrThrow(fallbackUrl, "invalid_request_url");
    return `${fallback.origin}${fallback.pathname}`;
  }
};
