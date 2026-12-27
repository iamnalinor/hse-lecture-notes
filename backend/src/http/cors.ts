import type { Env } from "../types";

/** The wait of a refusal: not CORS-safelisted, so a page reads it only when the answer exposes it. */
const EXPOSED_RESPONSE_HEADER = "Retry-After";

/** The one origin that asked, when the Worker lists it; otherwise null. */
export function corsOrigin(request: Request, env: Pick<Env, "ALLOWED_ORIGINS">): null | string {
  const origin = request.headers.get("Origin");
  if (origin === null) {
    return null;
  }
  const allowed = env.ALLOWED_ORIGINS.split(",")
    .map((candidate) => candidate.trim())
    .filter(Boolean);
  return allowed.includes(origin) ? origin : null;
}

/**
CORS of every answer. It names the one origin that asked, never `*`: `/v1/allowance` sets a cookie
(the relay's copy of the allowance), and a browser exposes a credentialed response to an exact match
only. A page reads the wait of a 429 only because every answer exposes `Retry-After`.
*/
export function withCorsHeaders(headers: Headers, origin: null | string): Headers {
  if (origin !== null) {
    headers.set("Access-Control-Allow-Origin", origin);
    headers.set("Access-Control-Allow-Credentials", "true");
    headers.set("Vary", "Origin");
  }
  headers.set("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  headers.set(
    "Access-Control-Allow-Headers",
    "Content-Type, Authorization, X-Browser-Token, X-Session-Token, X-Allowance-Token",
  );
  headers.set("Access-Control-Max-Age", "86400");
  // A route may name response headers of its own: they stay, and the wait is named exactly once,
  // whatever its spelling (header names are case-insensitive).
  const named = (headers.get("Access-Control-Expose-Headers") ?? "")
    .split(",")
    .map((name) => name.trim())
    .filter((name) => name !== "" && name.toLowerCase() !== EXPOSED_RESPONSE_HEADER.toLowerCase());
  headers.set("Access-Control-Expose-Headers", [...named, EXPOSED_RESPONSE_HEADER].join(", "));
  return headers;
}

type ResponseCors = {
  allowedOrigin: null | string;
  /** Route headers such as `Set-Cookie` and `Retry-After`. */
  extra?: Headers;
};

export function jsonResponse(
  status: number,
  body: Record<string, unknown>,
  { allowedOrigin: origin, extra }: ResponseCors,
): Response {
  const headers = new Headers({
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  // `append`: several `Set-Cookie` values must not replace each other.
  extra?.forEach((value, name) => {
    headers.append(name, value);
  });
  return Response.json(body, {
    status,
    headers: withCorsHeaders(headers, origin),
  });
}
