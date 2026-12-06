/**
Parsing of client addresses. One parser feeds every place that groups requests by network: the
chat quotas (`normalizeIpAddress`) and the rate limits (`rate-limit/network-key.ts`).
*/

export type ParsedIpAddress =
  | { readonly family: 4; readonly octets: readonly number[] }
  | { readonly family: 6; readonly groups: readonly number[] };

// No leading zeros: `01.2.3.4` is not an address a network stack prints, so it gets no key of its own.
const IPV4_OCTET = "(?:0|[1-9]\\d{0,2})";
const IPV4_PATTERN = new RegExp(`^${IPV4_OCTET}(?:\\.${IPV4_OCTET}){3}$`, "u");
const IPV6_GROUP = /^[0-9a-f]{1,4}$/iu;
const IPV6_GROUPS = 8;
const IPV4_MAPPING_PREFIX = [0, 0, 0, 0, 0, 0xff_ff];

function parseIpv4(text: string): null | readonly number[] {
  if (!IPV4_PATTERN.test(text)) {
    return null;
  }
  const octets: number[] = text.split(".").map(Number);
  return octets.every((octet) => octet <= 255) ? octets : null;
}

/** The colon-separated 16-bit groups of one side of `::`; an empty side has none. */
function parseGroups(half: string): null | number[] {
  if (half === "") {
    return [];
  }
  const groups: number[] = [];
  for (const group of half.split(":")) {
    if (!IPV6_GROUP.test(group)) {
      return null;
    }
    groups.push(Number.parseInt(group, 16));
  }
  return groups;
}

/** Replaces a dotted IPv4 tail (`::ffff:1.2.3.4`) by the two groups it stands for. */
function withIpv4Tail(value: string): null | string {
  const lastColon = value.lastIndexOf(":");
  const tail = value.slice(lastColon + 1);
  if (!tail.includes(".")) {
    return value;
  }
  const octets = lastColon === -1 ? null : parseIpv4(tail);
  if (octets === null) {
    return null;
  }
  const word = (index: number): number => ((octets[index] ?? 0) << 8) | (octets[index + 1] ?? 0);
  const groups = `${word(0).toString(16)}:${word(2).toString(16)}`;
  return `${value.slice(0, lastColon + 1)}${groups}`;
}

// A zone index after `%` names an interface and is not part of the address. What follows must be a
// zone id (RFC 6874 `ZoneID`, such as `eth0`): a bare `%` makes a broken address, not a zoned one.
// eslint-disable-next-line regexp/prefer-w -- spell out the ASCII unreserved characters of a raw zone
const IPV6_ZONE_ID = /^[A-Za-z0-9._~-]+$/u;

/** The address without its zone index, or null when what follows `%` is not a zone id. */
function withoutZone(text: string): null | string {
  const [address = "", zone, ...extraZones] = text.split("%");
  const isZone = zone === undefined || (extraZones.length === 0 && IPV6_ZONE_ID.test(zone));
  return isZone ? address : null;
}

/** The address without its zone index and with a dotted tail replaced by its two groups. */
function normalizedAddress(text: string): null | string {
  const unzoned = withoutZone(text);
  return unzoned === null ? null : withIpv4Tail(unzoned);
}

/** The eight 16-bit groups of an IPv6 address in any accepted spelling, or null for anything else. */
function parseIpv6(text: string): null | readonly number[] {
  const value = normalizedAddress(text);
  if (value === null) {
    return null;
  }
  const [head = "", tail, ...extra] = value.split("::");
  if (extra.length > 0) {
    return null;
  }
  if (tail === undefined) {
    const full = parseGroups(head);
    return full?.length === IPV6_GROUPS ? full : null;
  }
  return compressedGroups(parseGroups(head), parseGroups(tail));
}

/** The groups of an address written with `::`, which stands for one to seven zero groups. */
function compressedGroups(leading: null | number[], trailing: null | number[]): null | number[] {
  if (leading === null || trailing === null || leading.length + trailing.length >= IPV6_GROUPS) {
    return null;
  }
  const zeros = Array.from({ length: IPV6_GROUPS - leading.length - trailing.length }, () => 0);
  return [...leading, ...zeros, ...trailing];
}

export function parseIpAddress(raw: null | string | undefined): null | ParsedIpAddress {
  if (raw === null || raw === undefined) {
    return null;
  }
  const text = raw.trim();
  const octets = parseIpv4(text);
  if (octets !== null) {
    return { family: 4, octets };
  }
  if (!text.includes(":")) {
    return null;
  }
  const groups = parseIpv6(text);
  return groups === null ? null : { family: 6, groups };
}

/** The IPv4 address an IPv4-mapped IPv6 address carries (`::ffff:a.b.c.d`), if it is one. */
export function ipv4FromMapped(groups: readonly number[]): null | string {
  const isMapped =
    groups.length === IPV6_GROUPS &&
    IPV4_MAPPING_PREFIX.every((group, index) => groups[index] === group);
  if (!isMapped || groups[5] !== 0xff_ff) {
    return null;
  }
  const high = groups[6] ?? 0;
  const low = groups[7] ?? 0;
  return [high >> 8, high & 255, low >> 8, low & 255].join(".");
}

/**
The chat quota identity of a client address: IPv4 as printed, IPv6 as its /64. An IPv4-mapped
IPv6 address is the IPv4 address it carries, so one client counts once however the edge reports
it. Anything unparsable shares `0.0.0.0`: a request without an address gets no identity of its own.
*/
export function normalizeIpAddress(rawIp: null | string | undefined): string {
  const parsed = parseIpAddress(rawIp);
  if (parsed === null) {
    return "0.0.0.0";
  }
  if (parsed.family === 4) {
    return parsed.octets.join(".");
  }
  const mapped = ipv4FromMapped(parsed.groups);
  if (mapped !== null) {
    return mapped;
  }
  const prefix = parsed.groups.slice(0, 4).map((group) => group.toString(16).padStart(4, "0"));
  return `${prefix.join(":")}::/64`;
}

/**
The only source of a client address. `CF-Connecting-IP` is written by the edge; the
`X-Forwarded-For` a Worker sees starts with what the client sent, so it decides nothing.
*/
export function clientIp(request: Request): null | string {
  const header = request.headers.get("CF-Connecting-IP");
  if (header === null) {
    return null;
  }
  const address = header.trim();
  return address.length === 0 ? null : address;
}
