import { describe, expect, it } from "vitest";

import { browserMessage, transportMessage } from "#web/features/contests/diagnostic-details.ts";
import { redactDiagnostic } from "#web/features/contests/local-diagnostic.ts";
import { errorFromWorkerFrame, mapHookError } from "#web/features/contests/wsproxy/errors.ts";

describe("local restore diagnostics", () => {
  it("keeps a browser reason separate from the log-safe transport error", () => {
    const failure = new TypeError("Socket blocked for notice@example.test: password=fixture-pass");
    const error = mapHookError(failure);
    expect(error.message).toBe("offline (relay_url_failed)");
    expect(error.cause).toBe("relay setup failed");
    expect(browserMessage(failure)).toBe(
      "Socket blocked for notice@example.test: password=[redacted]",
    );
    expect(transportMessage(error)).toBe(`offline (${browserMessage(failure)})`);
  });

  it("omits unlabelled values from known request credential fields", () => {
    const error = errorFromWorkerFrame({
      errorKind: "offline",
      retryable: false,
      reason: "transport_error",
      diagnostic: "Socket closed with fixture+value and bare-id · contact=notice@example.test",
    });
    const request = {
      method: "POST",
      url: "https://example.test/contest",
      body: new URLSearchParams({ password: "fixture value", SID: "bare-id" }),
    } as const;
    expect(error.message).toBe("offline (transport_error)");
    expect(transportMessage(error, request)).toBe(
      "offline (Socket closed with [redacted] and [redacted] · contact=notice@example.test)",
    );
  });

  it("redacts quoted values and full credential headers without changing surrounding text", () => {
    const detail =
      'Обновление · "password": "two words" · Cookie: a=1; b=2 · Authorization: Bearer abc · ресурс /catalog/42';
    const expected =
      'Обновление · "password": [redacted] · Cookie: [redacted] · Authorization: [redacted] · ресурс /catalog/42';
    expect(redactDiagnostic(detail)).toBe(expected);
    expect(redactDiagnostic(expected)).toBe(expected);
  });
});
