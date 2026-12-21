import { ipv4FromMapped, parseIpAddress } from "../http/ip-address";

/** The one key shared by every request whose address cannot be parsed: limited together, never skipped. */
export const UNKNOWN_NETWORK_KEY = "unknown";

/**
Groups requests by client network for the rate limits: one IPv4 address, or one IPv6 /48 (a
carrier hands a phone a new /64 whenever it reconnects, so a /64 is not a stable group).
Cloudflare reports an IPv4 client inside IPv6 as `::ffff:a.b.c.d`; both spellings must open the
same counter. This is a limit key only: it is never logged.
*/
export function networkKey(ip: null | string | undefined): string {
  const parsed = parseIpAddress(ip);
  if (parsed === null) {
    return UNKNOWN_NETWORK_KEY;
  }
  if (parsed.family === 4) {
    return `v4:${parsed.octets.join(".")}`;
  }
  const mapped = ipv4FromMapped(parsed.groups);
  if (mapped !== null) {
    return `v4:${mapped}`;
  }
  const prefix = parsed.groups.slice(0, 3).map((group) => group.toString(16));
  return `v6:${prefix.join(":")}`;
}
