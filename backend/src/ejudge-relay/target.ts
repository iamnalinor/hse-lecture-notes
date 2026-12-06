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

export function relayTarget(url: URL, configured = ""): null | SocketAddress {
  if (!url.pathname.startsWith(RELAY_PATH_PREFIX) || /[?#]/u.test(url.href)) {
    return null;
  }
  const requested = url.pathname.slice(RELAY_PATH_PREFIX.length).toLowerCase();
  const candidates = configured.split(",");
  for (const candidate of candidates) {
    const entry = candidate.trim().toLowerCase();
    if (entry === requested) {
      return endpoint(entry);
    }
  }
  return null;
}
