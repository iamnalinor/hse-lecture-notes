import { defined } from "./defined";
import { isNonEmpty } from "./text";

const encoder = new TextEncoder();
const decoder = new TextDecoder();

export function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCodePoint(byte);
  }
  return btoa(binary)
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll(/={1,2}$/g, "");
}

export function base64UrlToBytes(input: string): Uint8Array {
  const padded =
    input.replaceAll("-", "+").replaceAll("_", "/") + "=".repeat((4 - (input.length % 4)) % 4);
  const binary = atob(padded);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    // `atob` yields only code points below 256, so the fallback is unreachable.
    out[i] = binary.codePointAt(i) ?? 0;
  }
  return out;
}

export function randomToken(byteLength = 24): string {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return bytesToBase64Url(bytes);
}

export async function sha256Hex(input: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(input));
  const bytes = new Uint8Array(digest);
  let hex = "";
  for (const byte of bytes) {
    hex += byte.toString(16).padStart(2, "0");
  }
  return hex;
}

async function importHmacKey(secret: string, usages: ("sign" | "verify")[]): Promise<CryptoKey> {
  return await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    usages,
  );
}

export async function hmacSignBase64Url(secret: string, data: string): Promise<string> {
  const key = await importHmacKey(secret, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, encoder.encode(data));
  return bytesToBase64Url(new Uint8Array(sig));
}

export async function isValidHmacBase64Url(
  secret: string,
  data: string,
  signatureBase64Url: string,
): Promise<boolean> {
  try {
    const key = await importHmacKey(secret, ["verify"]);
    const sigBytes = base64UrlToBytes(signatureBase64Url);
    return await crypto.subtle.verify("HMAC", key, sigBytes, encoder.encode(data));
  } catch {
    return false;
  }
}

// =============================================================================
// Signed permanent browserToken: "<browserId>.<hmacSig>"
// =============================================================================

export async function mintBrowserToken(
  secret: string,
  browserId = randomToken(18),
): Promise<{
  browserId: string;
  browserToken: string;
}> {
  const sig = await hmacSignBase64Url(secret, browserId);
  return {
    browserId,
    browserToken: `${browserId}.${sig}`,
  };
}

/** The shape of every id `mintBrowserToken` issues; a claim must have it to be used as a key. */
export function isBrowserId(value: unknown): value is string {
  return typeof value === "string" && value.length >= 8 && value.length <= 128;
}

export async function verifyBrowserToken(
  secret: string,
  token: null | string | undefined,
): Promise<null | { browserId: string; browserToken: string }> {
  if (!isNonEmpty(token)) {
    return null;
  }
  const dot = token.indexOf(".");
  if (dot <= 0 || dot !== token.lastIndexOf(".")) {
    return null;
  }
  const browserId = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  if (!isBrowserId(browserId) || sig.length < 16) {
    return null;
  }
  const isOk = await isValidHmacBase64Url(secret, browserId, sig);
  return isOk ? { browserId, browserToken: token } : null;
}

// =============================================================================
// HS256 JWT sign & verify
// =============================================================================

export async function signHs256Jwt(secret: string, payload: object): Promise<string> {
  const headerB64 = bytesToBase64Url(encoder.encode(JSON.stringify({ alg: "HS256", typ: "JWT" })));
  const payloadB64 = bytesToBase64Url(encoder.encode(JSON.stringify(payload)));
  const signingInput = `${headerB64}.${payloadB64}`;
  const sigB64 = await hmacSignBase64Url(secret, signingInput);
  return `${signingInput}.${sigB64}`;
}

export async function verifyHs256Jwt<T extends { exp?: number }>(
  secret: string,
  token: null | string | undefined,
  nowMs = Date.now(),
): Promise<null | T> {
  if (!isNonEmpty(token)) {
    return null;
  }
  const parts = token.split(".");
  if (parts.length !== 3) {
    return null;
  }
  const [headerB64, payloadB64, sigB64] = parts as [string, string, string];
  try {
    const header = JSON.parse(decoder.decode(base64UrlToBytes(headerB64))) as { alg?: string };
    if (header.alg !== "HS256") {
      return null;
    }
    const isOk = await isValidHmacBase64Url(secret, `${headerB64}.${payloadB64}`, sigB64);
    if (!isOk) {
      return null;
    }
    const payload = JSON.parse(decoder.decode(base64UrlToBytes(payloadB64))) as T;
    return typeof payload.exp === "number" && payload.exp * 1000 <= nowMs ? null : payload;
  } catch {
    return null;
  }
}

// =============================================================================
// AES-256-GCM encryption for codex_credentials in D1
// =============================================================================

async function deriveAesKey(rawSecret: string): Promise<CryptoKey> {
  const hash = await crypto.subtle.digest("SHA-256", encoder.encode(rawSecret));
  return await crypto.subtle.importKey("raw", hash, { name: "AES-GCM" }, false, [
    "encrypt",
    "decrypt",
  ]);
}

export async function encryptJsonAesGcm(secret: string, data: unknown): Promise<string> {
  const key = await deriveAesKey(secret);
  const iv = new Uint8Array(12);
  crypto.getRandomValues(iv);
  const plaintext = encoder.encode(JSON.stringify(data));
  const ciphertext = new Uint8Array(
    await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, plaintext),
  );
  return `v1.${bytesToBase64Url(iv)}.${bytesToBase64Url(ciphertext)}`;
}

export async function decryptJsonAesGcm<T>(secret: string, encoded: string): Promise<T> {
  const parts = encoded.split(".");
  if (parts.length !== 3 || parts[0] !== "v1") {
    throw new Error("Invalid encrypted payload format");
  }
  const key = await deriveAesKey(secret);
  const iv = base64UrlToBytes(defined(parts[1]));
  const ciphertext = base64UrlToBytes(defined(parts[2]));
  const plaintext = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, ciphertext);
  return JSON.parse(decoder.decode(plaintext)) as T;
}

// =============================================================================
// RS256 JWKS verification (Telegram OIDC id_token)
// =============================================================================

export type JwkKey = JsonWebKey & {
  kid?: string;
  alg?: string;
  use?: string;
};

export type JwksDocument = {
  keys: JwkKey[];
};

function parseSegment(segment: string | undefined): unknown {
  const bytes = base64UrlToBytes(defined(segment));
  return JSON.parse(decoder.decode(bytes));
}

export function decodeJwtUnverified(token: string): null | {
  header: { alg?: string; kid?: string; typ?: string };
  payload: unknown;
  signingInput: string;
  signature: Uint8Array;
} {
  const parts = token.split(".");
  if (parts.length !== 3) {
    return null;
  }
  try {
    // A segment may hold any JSON value, including null.
    const header = parseSegment(parts[0]) as null | {
      alg?: string;
      kid?: string;
      typ?: string;
    };
    if (header === null) {
      return null;
    }
    const payload = parseSegment(parts[1]);
    const signature = base64UrlToBytes(defined(parts[2]));
    return {
      header,
      payload,
      signingInput: `${parts[0]}.${parts[1]}`,
      signature,
    };
  } catch {
    return null;
  }
}

export async function verifyRs256JwtWithJwks<T extends Record<string, unknown>>(
  token: string,
  jwks: JwksDocument,
): Promise<null | T> {
  const parsed = decodeJwtUnverified(token);
  if (parsed?.header.alg !== "RS256") {
    return null;
  }

  const candidates = isNonEmpty(parsed.header.kid)
    ? jwks.keys.filter((k) => k.kid === parsed.header.kid)
    : jwks.keys;

  for (const jwk of candidates) {
    if (jwk.kty !== "RSA") {
      continue;
    }
    try {
      const key = await crypto.subtle.importKey(
        "jwk",
        jwk,
        { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
        false,
        ["verify"],
      );
      const isValid = await crypto.subtle.verify(
        "RSASSA-PKCS1-v1_5",
        key,
        parsed.signature,
        encoder.encode(parsed.signingInput),
      );
      if (isValid) {
        return parsed.payload as T;
      }
    } catch {
      // try next matching key
    }
  }
  return null;
}
