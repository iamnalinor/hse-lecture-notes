import { describe, expect, it, vi } from "vitest";

import { isProviderError, providerError } from "#web/features/contests/wsproxy/contract.ts";
import {
  classifyWorkerError,
  CURLE_OPERATION_TIMEDOUT,
  CurlTransferError,
  errorFromWorkerFrame,
  extractCurlErrorCode,
  mapHookError,
} from "#web/features/contests/wsproxy/errors.ts";
import {
  normalizeAssetsBaseUrl,
  normalizeRelayUrl,
  parseRequestOrigin,
  sanitizeHttpUrl,
} from "#web/features/contests/wsproxy/url-safety.ts";

const captureThrow = (fn: () => unknown): unknown => {
  try {
    fn();
    return undefined;
  } catch (error) {
    return error;
  }
};

const plainHttp = (target: string) => `http://${target}`;

describe("url-safety", () => {
  it("requires HTTPS even for loopback in production", () => {
    vi.stubEnv("DEV", false);
    try {
      expect(() => parseRequestOrigin("http://127.0.0.1/")).toThrow();
      expect(() => parseRequestOrigin(plainHttp("lvh.me/"))).toThrow();
      expect(parseRequestOrigin("https://contest.solutions/")).toBe("https://contest.solutions");
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("normalizes ws and wss relay URLs with a trailing slash", () => {
    expect(normalizeRelayUrl("wss://hse-api.nalinor.dev/v1/ejudge/ws")).toBe(
      "wss://hse-api.nalinor.dev/v1/ejudge/ws/",
    );
    expect(normalizeRelayUrl("ws://127.0.0.1:8787/v1/ejudge/ws/")).toBe(
      "ws://127.0.0.1:8787/v1/ejudge/ws/",
    );
  });

  it.each([
    "https://hse-api.nalinor.dev/v1/ejudge/ws/",
    "wss://hse-api.nalinor.dev/v1/ejudge/ws/?token=secret",
    "wss://hse-api.nalinor.dev/v1/ejudge/ws/#frag",
    "wss://user:pass@hse-api.nalinor.dev/v1/ejudge/ws/",
    "not-a-url",
  ])("rejects disallowed relay URL %s with protocol ProviderError", (badUrl) => {
    const thrown = captureThrow(() => normalizeRelayUrl(badUrl));
    expect(isProviderError(thrown)).toBe(true);
    expect(thrown).toMatchObject({ kind: "protocol", retryable: false });
    const message = thrown instanceof Error ? thrown.message : "";
    expect(message).not.toContain("secret");
    expect(message).not.toContain("pass");
  });

  it("resolves relative asset URLs including PR preview base paths", () => {
    expect(normalizeAssetsBaseUrl("/bj/curl", "https://hse.nalinor.dev/ejudge/")).toBe(
      "https://hse.nalinor.dev/bj/curl/",
    );
    expect(normalizeAssetsBaseUrl("/pr-74/bj/curl/", "https://hse.nalinor.dev/pr-74/ejudge")).toBe(
      "https://hse.nalinor.dev/pr-74/bj/curl/",
    );
    expect(() => normalizeAssetsBaseUrl(" ".repeat(3))).toThrow();
  });

  it("strips credentials, query strings, and fragments from response URLs", () => {
    expect(
      sanitizeHttpUrl(
        "https://alice:pw@contest.solutions/cgi-bin/new-client?SID=sec123&EJSID=ejs456#top",
        "https://contest.solutions/cgi-bin/new-client",
      ),
    ).toBe("https://contest.solutions/cgi-bin/new-client");
    expect(sanitizeHttpUrl("", "http://127.0.0.1:8080/cgi-bin/new-client?SID=hidden")).toBe(
      "http://127.0.0.1:8080/cgi-bin/new-client",
    );
  });

  it("validates http and https request origins", () => {
    expect(parseRequestOrigin("https://contest.solutions/cgi-bin/new-client?json=1")).toBe(
      "https://contest.solutions",
    );
    expect(parseRequestOrigin("http://127.0.0.1:8080/cgi-bin/new-client")).toBe(
      "http://127.0.0.1:8080",
    );
    expect(parseRequestOrigin(plainHttp("lvh.me:8080/cgi-bin"))).toBe(plainHttp("lvh.me:8080"));
    expect(() => parseRequestOrigin(plainHttp("contest.solutions:443/"))).toThrow();
    expect(() => parseRequestOrigin("http://lvh.me.example/")).toThrow();
    expect(() => parseRequestOrigin("wss://contest.solutions/file")).toThrow();
  });
});

describe("error classification and secret redaction", () => {
  it("extracts numeric libcurl error codes without leaking URLs", () => {
    expect(extractCurlErrorCode(new CurlTransferError(18))).toBe(18);
    expect(
      extractCurlErrorCode(
        new TypeError(
          'Request "https://contest.solutions/cgi-bin/new-client?SID=secret" failed with error code 56: Failure when receiving data from the peer',
        ),
      ),
    ).toBe(56);
    expect(extractCurlErrorCode(new Error("generic failure"))).toBeNull();
  });

  it("maps curl codes, timeout, TLS verification failure, and abort to contract errors", () => {
    expect(classifyWorkerError(new CurlTransferError(CURLE_OPERATION_TIMEDOUT), null)).toEqual({
      errorKind: "timeout",
      retryable: true,
      curlCode: 28,
      reason: "curl_28",
    });
    expect(classifyWorkerError(new CurlTransferError(60), null)).toEqual({
      errorKind: "offline",
      retryable: false,
      curlCode: 60,
      reason: "curl_60",
    });
    expect(classifyWorkerError(new CurlTransferError(18), null)).toEqual({
      errorKind: "offline",
      retryable: true,
      curlCode: 18,
      reason: "curl_18",
    });

    // Firefox reports a body broken mid-way as an AbortError nobody asked for.
    const brokenBody = new DOMException("The operation was aborted.", "AbortError");
    expect(classifyWorkerError(brokenBody, null)).toEqual({
      errorKind: "offline",
      retryable: true,
      curlCode: null,
      reason: "transport_error",
    });
    expect(classifyWorkerError(brokenBody, "abort")).toMatchObject({ errorKind: "abort" });

    const aborted = errorFromWorkerFrame({
      errorKind: "abort",
      retryable: false,
      reason: "aborted",
    });
    expect(aborted.name).toBe("AbortError");
    expect(isProviderError(aborted)).toBe(false);

    const timeoutErr = errorFromWorkerFrame({
      errorKind: "timeout",
      retryable: true,
      reason: "timeout",
      timeoutMs: 2500,
    });
    expect(isProviderError(timeoutErr)).toBe(true);
    expect(timeoutErr.message).toBe("timeout (2500 ms)");
  });

  it("maps allowance hook failures and never leaks tokens in ProviderError", () => {
    const secret = "eyJhbGciOiJIUzI1NiJ9.allowance-secret-token.sig";
    const rateLimited = mapHookError(
      new Error(`HTTP 429 rate_limited for ${secret}, повтори через 60 с`),
    );
    expect(isProviderError(rateLimited)).toBe(true);
    expect(rateLimited).toMatchObject({ kind: "rateLimited", retryable: false });
    expect(rateLimited.message).not.toContain(secret);
    expect(JSON.stringify(rateLimited)).not.toContain(secret);

    const forbidden = mapHookError(new Error(`HTTP 403 turnstile_failed ${secret}`));
    expect(isProviderError(forbidden) && forbidden.kind === "forbidden").toBe(true);
    expect(forbidden.message).not.toContain(secret);

    const passthrough = providerError({ kind: "offline", retryable: true }, "upstream", {
      reason: "curl_7",
    });
    expect(mapHookError(passthrough)).toBe(passthrough);

    const controller = new AbortController();
    controller.abort();
    const aborted = mapHookError(new Error("cancelled"), controller.signal);
    expect(aborted.name).toBe("AbortError");
  });
});
