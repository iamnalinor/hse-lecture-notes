import { findMaterialTarget, isHistoryTraversal, openTargetDetails } from "../src/shared/ui/dom.ts";

/** Native block-start alignment includes scroll margins and is clamped at either end of the document. */
const isAtFragment = (target: Element): boolean => {
  const scroller = document.scrollingElement ?? document.documentElement;
  const margin = Number(getComputedStyle(target).scrollMarginTop.replace(/px$/u, ""));
  const padding = getComputedStyle(scroller).scrollPaddingTop;
  const top =
    globalThis.scrollY +
    target.getBoundingClientRect().top -
    margin -
    (padding === "auto" ? 0 : Number(padding.replace(/px$/u, "")));
  const aligned = Math.max(0, Math.min(top, scroller.scrollHeight - scroller.clientHeight));
  return Math.abs(aligned - globalThis.scrollY) <= 1;
};

/** Browsers may repeat the fragment jump just before load, after a reader has scrolled away. */
const keepReadingPosition = (hash: string, target: Element): void => {
  if (document.readyState === "complete") {
    return;
  }
  let offset = globalThis.scrollY;
  const record = (): void => {
    if (document.readyState !== "complete" && !isAtFragment(target)) {
      offset = globalThis.scrollY;
    }
  };
  globalThis.addEventListener("scroll", record, { passive: true });
  globalThis.addEventListener(
    "load",
    () => {
      globalThis.removeEventListener("scroll", record);
      if (Object.is(location.hash, hash) && isAtFragment(target)) {
        globalThis.scrollTo(0, offset);
      }
    },
    { once: true },
  );
};

const listenForScrollIntent = (
  root: HTMLElement,
  hash: string,
  target: Element | null,
): AbortSignal => {
  const { dataset } = root;
  const stop = new AbortController();
  const onInput = (): void => {
    dataset["entryScroll"] = hash;
    stop.abort();
    if (target !== null) {
      keepReadingPosition(hash, target);
    }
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
  const root = document.querySelector<HTMLElement>(
    "html:not([data-prerender-mismatch]) #root[data-route]",
  );
  const hash = location.hash;
  if (root === null || hash === "") {
    return;
  }
  const doc = location.pathname.replace(/\/$/u, "").split("/").pop() ?? "";
  const target = findMaterialTarget(hash, doc);
  const signal = listenForScrollIntent(root, hash, target);
  if (target !== null && !isHistoryTraversal()) {
    jumpToAnchor(hash, signal, target);
  }
};

const jumpToAnchor = (hash: string, signal: AbortSignal, target: Element): void => {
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
