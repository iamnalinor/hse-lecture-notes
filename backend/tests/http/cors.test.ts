import { describe, expect, test } from "bun:test";

import type { Env } from "../../src/types";

import { corsOrigin, withCorsHeaders } from "../../src/http/cors";

const API = "https://hse-api.nalinor.dev";
const SITE = "https://hse.nalinor.dev";
const env = { ALLOWED_ORIGINS: `${SITE}, https://hse-preview.nalinor.dev` } as Pick<
  Env,
  "ALLOWED_ORIGINS"
>;

const asking = (origin: string) =>
  new Request(`${API}/v1/allowance`, { headers: { Origin: origin } });

describe("CORS of the Worker's answers", () => {
  test("an allowed origin may read the answer and the wait of a refusal", () => {
    const response = withCorsHeaders(
      new Headers({ "Retry-After": "60" }),
      corsOrigin(asking(SITE), env),
    );
    expect(Object.fromEntries(response)).toEqual({
      "access-control-allow-credentials": "true",
      "access-control-allow-headers":
        "Content-Type, Authorization, X-Browser-Token, X-Session-Token, X-Allowance-Token",
      "access-control-allow-methods": "GET, POST, OPTIONS",
      "access-control-allow-origin": SITE,
      "access-control-expose-headers": "Retry-After",
      "access-control-max-age": "86400",
      "retry-after": "60",
      vary: "Origin",
    });
  });

  test("the headers a route exposes stay, and none is named twice", () => {
    const headers = new Headers({
      "Access-Control-Expose-Headers": " X-Request-Id, retry-after ",
      "Retry-After": "30",
    });
    const response = withCorsHeaders(headers, SITE);
    expect(response.get("Access-Control-Expose-Headers")).toBe("X-Request-Id, Retry-After");
    expect(response.get("Retry-After")).toBe("30");
  });

  test("the origin has to be the one that asked, spelled exactly as listed", () => {
    for (const origin of [
      "https://hse-preview.nalinor.dev",
      // Another scheme, a port, a path or a subdomain is another origin.
      // eslint-disable-next-line sonarjs/no-clear-text-protocols, unicorn/prefer-https -- plain HTTP of the listed host is another origin: the case under test
      "http://hse.nalinor.dev",
      "https://hse.nalinor.dev:443",
      "https://hse.nalinor.dev/",
      "https://chat.hse.nalinor.dev",
      "https://hse.nalinor.dev.evil.test",
    ]) {
      expect(corsOrigin(asking(origin), env)).toBe(
        origin === "https://hse-preview.nalinor.dev" ? origin : null,
      );
    }
    expect(corsOrigin(new Request(`${API}/v1/health`), env)).toBeNull();
  });

  test("without an allowed origin the answer carries no CORS grant", () => {
    const response = withCorsHeaders(new Headers(), corsOrigin(asking("https://other.test"), env));
    expect(response.has("Access-Control-Allow-Origin")).toBe(false);
    expect(response.has("Access-Control-Allow-Credentials")).toBe(false);
    expect(response.has("Vary")).toBe(false);
  });
});
