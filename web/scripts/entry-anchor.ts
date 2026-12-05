import { findMaterialTarget, isHistoryTraversal, openTargetDetails } from "../src/shared/ui/dom.ts";

/** Browsers may repeat the fragment jump just before load, after a reader has scrolled away. */
const keepReadingPosition = (hash: string): void => {
  if (document.readyState === "complete") {
    return;
  }
  let offset = globalThis.scrollY;
  const record = (): void => {
    if (document.readyState !== "complete") {
      offset = globalThis.scrollY;
    }
  };
  globalThis.addEventListener("scroll", record, { passive: true });
  globalThis.addEventListener(
    "load",
    () => {
      globalThis.removeEventListener("scroll", record);
      if (Object.is(location.hash, hash)) {
        globalThis.scrollTo(0, offset);
      }
    },
    { once: true },
  );
};

const listenForScrollIntent = (root: HTMLElement, hash: string): AbortSignal => {
  const { dataset } = root;
  const stop = new AbortController();
  const onInput = (): void => {
    dataset["entryScroll"] = hash;
    stop.abort();
    keepReadingPosition(hash);
  };
  for (const type of ["wheel", "pointerdown", "keydown", "touchstart"]) {
    globalThis.addEventListener(type, onInput, { passive: true, signal: stop.signal });
  }
  globalThis.addEventListener(
    "reader-mount",
    () => {
      stop.abort();
    },
    { once: true, signal: stop.signal },
  );
  return stop.signal;
};

const scrollOnEntry = (): void => {
  const root = document.querySelector<HTMLElement>("#root[data-route]");
  const hash = location.hash;
  if (root === null || hash === "") {
    return;
  }
  const signal = listenForScrollIntent(root, hash);
  if (!isHistoryTraversal()) {
    jumpToAnchor(hash, signal);
  }
};

const jumpToAnchor = (hash: string, signal: AbortSignal): void => {
  const doc = location.pathname.replace(/\/$/u, "").split("/").pop() ?? "";
  const target = findMaterialTarget(hash, doc);
  if (target === null) {
    return;
  }
  openTargetDetails(target);
  target.scrollIntoView();
  const finishScroll = async (): Promise<void> => {
    await document.fonts.ready;
    globalThis.requestAnimationFrame(() => {
      if (!signal.aborted && Object.is(location.hash, hash)) {
        target.scrollIntoView();
      }
    });
  };
  globalThis.requestAnimationFrame(() => void finishScroll());
};
scrollOnEntry();
