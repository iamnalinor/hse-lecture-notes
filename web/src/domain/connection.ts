/** The part of `NetworkInformation` the rule reads; every field may be absent. */
export type ConnectionInfo = {
  readonly effectiveType?: string | undefined;
  readonly saveData?: boolean | undefined;
  readonly type?: string | undefined;
};

const UNMETERED_TYPES: ReadonlySet<string> = new Set(["ethernet", "wifi"]);
/** Wi-Fi this slow would make the page itself wait: leave the bandwidth to the reader. */
const SLOW_EFFECTIVE_TYPES: ReadonlySet<string> = new Set(["2g", "slow-2g"]);

const isUnmetered = (connection: ConnectionInfo): boolean =>
  connection.type !== undefined && UNMETERED_TYPES.has(connection.type);

const isSlow = (connection: ConnectionInfo): boolean =>
  connection.effectiveType !== undefined && SLOW_EFFECTIVE_TYPES.has(connection.effectiveType);

type Device = { readonly isDesktop?: boolean };

/** Mobile background downloads require a known Wi-Fi or Ethernet connection.
Desktop browsers can omit the connection type, so allow unknown connections there. */
export const canAutoDownload = (
  connection: ConnectionInfo | undefined,
  { isDesktop = false }: Device = {},
): boolean => {
  if (connection === undefined) {
    return isDesktop;
  }
  if (connection.saveData === true || isSlow(connection)) {
    return false;
  }
  return connection.type === undefined ? isDesktop : isUnmetered(connection);
};

/** A desktop or a laptop: the main pointer is precise and can hover (not a touch screen). */
export const isDesktopDevice = (): boolean =>
  typeof globalThis.matchMedia === "function" &&
  globalThis.matchMedia("(hover: hover) and (pointer: fine)").matches;
