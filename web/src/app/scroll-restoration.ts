export const SCROLL_POSITIONS_KEY = "react-router-scroll-positions";

const browserEntryKey = (): string => {
  const state: unknown = globalThis.history.state;
  return typeof state === "object" &&
    state !== null &&
    "key" in state &&
    typeof state.key === "string"
    ? state.key
    : "default";
};

const isHistoryTraversal = (): boolean => {
  const navigation = globalThis.performance.getEntriesByType("navigation")[0];
  return navigation !== undefined && "type" in navigation && navigation.type === "back_forward";
};

/** An explicit document link wins over a saved offset. Browser history traversal still restores its offset. */
export const preferEntryAnchor = (): void => {
  if (globalThis.location.hash === "" || isHistoryTraversal()) {
    return;
  }
  try {
    const raw = globalThis.sessionStorage.getItem(SCROLL_POSITIONS_KEY);
    if (raw === null) {
      return;
    }
    const positions: unknown = JSON.parse(raw);
    if (typeof positions !== "object" || positions === null) {
      return;
    }
    Reflect.deleteProperty(positions, browserEntryKey());
    globalThis.sessionStorage.setItem(SCROLL_POSITIONS_KEY, JSON.stringify(positions));
  } catch {
    // The router already works without stored positions in a private or restricted window.
  }
};
