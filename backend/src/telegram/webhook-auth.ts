import { clientIp, parseIpAddress } from "../http/ip-address";
import { isNonEmpty } from "../text";

const encoder = new TextEncoder();

/** Domain-separated label hashed with `TELEGRAM_BOT_TOKEN` to derive the webhook secret header. */
const WEBHOOK_SECRET_LABEL = "hse-lecture-notes:telegram-webhook-secret:v1";

/** Official Telegram Bot API webhook IPv4 subnets: 149.154.160.0/20 and 91.108.4.0/22. */
const TELEGRAM_SUBNETS: readonly { network: number; mask: number }[] = [
  { network: ipv4ToUint32([149, 154, 160, 0]), mask: (~0 << (32 - 20)) >>> 0 },
  { network: ipv4ToUint32([91, 108, 4, 0]), mask: (~0 << (32 - 22)) >>> 0 },
];

function ipv4ToUint32(octets: readonly number[]): number {
  const [a = 0, b = 0, c = 0, d = 0] = octets;
  return ((a << 24) | (b << 16) | (c << 8) | d) >>> 0;
}

function bytesToHex(bytes: Uint8Array): string {
  let hex = "";
  for (const byte of bytes) {
    hex += byte.toString(16).padStart(2, "0");
  }
  return hex;
}

function hexToBytes(hex: string): null | Uint8Array {
  if (!/^[0-9a-f]{64}$/u.test(hex)) {
    return null;
  }
  const out = new Uint8Array(32);
  for (let i = 0; i < 32; i += 1) {
    out[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

async function importWebhookKey(
  botToken: string,
  usages: ("sign" | "verify")[],
): Promise<CryptoKey> {
  return await crypto.subtle.importKey(
    "raw",
    encoder.encode(botToken),
    { name: "HMAC", hash: "SHA-256" },
    false,
    usages,
  );
}

/** Derives the hex HMAC-SHA256 secret registered with Telegram `setWebhook`. */
export async function deriveWebhookSecret(botToken: string): Promise<string> {
  const key = await importWebhookKey(botToken, ["sign"]);
  const signature = await crypto.subtle.sign("HMAC", key, encoder.encode(WEBHOOK_SECRET_LABEL));
  return bytesToHex(new Uint8Array(signature));
}

/** Verifies `X-Telegram-Bot-Api-Secret-Token` in constant time using WebCrypto HMAC verification. */
export async function isValidWebhookSecret(
  botToken: null | string | undefined,
  headerValue: null | string | undefined,
): Promise<boolean> {
  if (!isNonEmpty(botToken?.trim()) || !isNonEmpty(headerValue)) {
    return false;
  }
  const provided = hexToBytes(headerValue);
  if (provided === null) {
    return false;
  }
  const key = await importWebhookKey(botToken.trim(), ["verify"]);
  return await crypto.subtle.verify("HMAC", key, provided, encoder.encode(WEBHOOK_SECRET_LABEL));
}

/** Allows only IPv4 addresses inside Telegram's webhook ranges; IPv6 and missing IPs fail closed. */
export function isTelegramWebhookIp(rawIp: null | string | undefined): boolean {
  const parsed = parseIpAddress(rawIp);
  if (parsed?.family !== 4) {
    return false;
  }
  const address = ipv4ToUint32(parsed.octets);
  return TELEGRAM_SUBNETS.some(({ network, mask }) => (address & mask) >>> 0 === network);
}

/** Checks secret header first, then CF-Connecting-IP, before any body bytes are read. */
export async function isAuthorizedTelegramWebhook(
  botToken: null | string | undefined,
  request: Request,
): Promise<boolean> {
  const isSecretOk = await isValidWebhookSecret(
    botToken,
    request.headers.get("X-Telegram-Bot-Api-Secret-Token"),
  );
  return isSecretOk && isTelegramWebhookIp(clientIp(request));
}
