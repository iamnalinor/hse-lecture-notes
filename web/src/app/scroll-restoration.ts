import type { createBrowserRouter } from "react-router";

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

/** Seed the router's initial state before its first layout effect can scroll a reader to the top. */
export const rememberEntryScroll = (router: ReturnType<typeof createBrowserRouter>): void => {
  const offset = globalThis.scrollY;
  globalThis.dispatchEvent(new Event("reader-mount"));
  const root = document.querySelector<HTMLElement>("#root");
  const isKeepHashPosition = root?.dataset["entryScroll"] === globalThis.location.hash;
  if (root !== null && !isKeepHashPosition) {
    delete root.dataset["entryScroll"];
  }
  if (root !== null && isKeepHashPosition) {
    const entry = router.state.location;
    const unsubscribe = router.subscribe(({ location }) => {
      if (location === entry) {
        return;
      }

      delete root.dataset["entryScroll"];
      unsubscribe();
    });
  }
  if (!isKeepHashPosition && (offset <= 0 || globalThis.location.hash !== "")) {
    return;
  }

  const release = router.enableScrollRestoration(
    { [router.state.location.key]: offset },
    () => offset,
  );
  release(); // ScrollRestoration takes over with the normal history map when it mounts.
};
