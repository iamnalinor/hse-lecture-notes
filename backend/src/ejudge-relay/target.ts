import { ALLOWANCE_COOKIE_PATH } from "../allowance-cookie";

export const RELAY_PATH_PREFIX = `${ALLOWANCE_COOKIE_PATH}/`;

function isValidLabel(part: string): boolean {
  return /^[a-z\d-]{1,63}$/u.test(part) && !part.startsWith("-") && !part.endsWith("-");
}

function endpoint(entry: string): null | SocketAddress {
  const match = /^([a-z\d.-]{1,253}):([1-9]\d{0,4})$/u.exec(entry);
  if (match === null) {
    return null;
  }
  const [, hostname = "", portText] = match;
  const labels = hostname.split(".");
  const last = labels.at(-1) ?? "";
  const port = Number(portText);
  // A numeric last label can name an IPv4 address, including its legacy hex and octal forms.
  return labels.some((part) => !isValidLabel(part)) ||
    /^(?:\d+|0x[\da-f]*)$/u.test(last) ||
    port > 65_535
    ? null
    : { hostname, port };
}

/** An absent usable configuration returns undefined. An unmatched request returns null. */
export function relayTarget(url: URL, configured = ""): null | SocketAddress | undefined {
  const requested =
    url.pathname.startsWith(RELAY_PATH_PREFIX) && !/[?#]/u.test(url.href)
      ? url.pathname.slice(RELAY_PATH_PREFIX.length).toLowerCase()
      : null;
  let unmatched: null | undefined;
  for (const candidate of configured.split(",")) {
    const entry = candidate.trim().toLowerCase();
    const target = endpoint(entry);
    if (target === null) {
      continue;
    }
    if (entry === requested) {
      return target;
    }
    unmatched = null;
  }
  return unmatched;
}
