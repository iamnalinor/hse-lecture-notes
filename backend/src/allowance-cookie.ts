/**
The relay's copy of the captcha allowance. The site and the API share the registrable domain, so
the browser attaches this first-party cookie to the WebSocket upgrade by itself: no token in the
URL (request URLs are traced) and no extra round trip. `HttpOnly` keeps it away from page scripts.
*/

export const ALLOWANCE_COOKIE_NAME = "hse_allowance";
/** The relay route only: the cookie never travels with chat or allowance requests. */
export const ALLOWANCE_COOKIE_PATH = "/v1/ejudge/ws";

const LOOPBACK_HOSTS = new Set(["127.0.0.1", "[::1]", "localhost"]);

/**
`Secure` everywhere but plain HTTP on loopback, where browsers refuse a `Secure` cookie and local
development and E2E need one. Any other plain HTTP request still gets `Secure`, so production and
preview cannot lose the flag because a request arrived without TLS.
*/
export function allowanceCookie(token: string, maxAgeSec: number, request: Request): string {
  const url = new URL(request.url);
  const isLocalDev = url.protocol === "http:" && LOOPBACK_HOSTS.has(url.hostname);
  return [
    `${ALLOWANCE_COOKIE_NAME}=${token}`,
    "HttpOnly",
    ...(isLocalDev ? [] : ["Secure"]),
    "SameSite=Lax",
    `Path=${ALLOWANCE_COOKIE_PATH}`,
    `Max-Age=${maxAgeSec}`,
  ].join("; ");
}

/** The allowance the browser attached to a relay request, or null when there is none. */
export function readAllowanceCookie(request: Request): null | string {
  const header = request.headers.get("Cookie");
  if (header === null) {
    return null;
  }
  for (const part of header.split(";")) {
    const [name, ...value] = part.trim().split("=");
    if (name === ALLOWANCE_COOKIE_NAME) {
      const token = value.join("=").trim();
      return token.length === 0 ? null : token;
    }
  }
  return null;
}
