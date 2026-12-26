import { useCallback, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";

/** How far from the screen a row is typeset: about two screens of a phone, so a scroll does not outrun it. */
const MARGIN = "1500px 0px";
/** The longest a waiting row lets a busy page go first, ms. */
const MAX_WAIT = 150;
/** Nobody reads at this speed: three pixels in a millisecond pass a phone's screen in a quarter of a second. */
const MAX_SPEED = 3;

/** Safari has no idle callbacks. */
const whenIdle = (task: () => void): void => {
  if (typeof requestIdleCallback === "undefined") {
    setTimeout(task, 16);
  } else {
    requestIdleCallback(task, { timeout: MAX_WAIT });
  }
};

/** How far a row is from the middle of the screen. */
const distance = (row: Element): number => {
  const { bottom, top } = row.getBoundingClientRect();
  return Math.abs((top + bottom) / 2 - window.innerHeight / 2);
};

const nearest = (rows: ReadonlySet<HTMLElement>): HTMLElement | undefined =>
  [...rows].map((row) => ({ far: distance(row), row })).toSorted((a, b) => a.far - b.far)[0]?.row;

/** Says whether the page flies by too fast to be read, since the previous question. */
const flingDetector = () => {
  let last = { at: performance.now(), y: window.scrollY };
  return (): boolean => {
    const now = { at: performance.now(), y: window.scrollY };
    const speed = Math.abs(now.y - last.y) / Math.max(now.at - last.at, 1);
    last = now;
    return speed > MAX_SPEED;
  };
};

/**
Typesets the rows near the screen one at a time, the nearest first, between the frames: a batch would hold the scroll.
A row left behind before its turn is dropped, and nothing is typeset while the page flies by.
*/
const typesetQueue = (typeset: (row: HTMLElement) => void) => {
  const waiting = new Set<HTMLElement>();
  const isFlung = flingDetector();
  let isScheduled = false;
  const schedule = (): void => {
    if (isScheduled || waiting.size === 0) {
      return;
    }
    isScheduled = true;
    whenIdle(() => {
      isScheduled = false;
      const row = isFlung() ? undefined : nearest(waiting);
      if (row !== undefined) {
        waiting.delete(row);
        typeset(row);
      }
      schedule();
    });
  };
  const observer = new IntersectionObserver(
    (entries) => {
      for (const { isIntersecting, target } of entries) {
        if (isIntersecting && target instanceof HTMLElement) {
          waiting.add(target);
        } else {
          waiting.delete(target as HTMLElement);
        }
      }
      schedule();
    },
    { rootMargin: MARGIN },
  );
  return {
    unwatch: (row: HTMLElement): void => {
      observer.unobserve(row);
      waiting.delete(row);
    },
    watch: (row: HTMLElement): void => {
      observer.observe(row);
    },
  };
};

/**
Which rows of a long list have their formulas typeset. Formulas are nearly all of the cost of a list (a hundred answers are 75 thousand elements), so a
row waits as plain text until it is near the screen, and stays typeset after that. Printing needs all of them.
*/
export const useDrawnRows = () => {
  const [drawn, setDrawn] = useState<ReadonlySet<number>>(() => new Set());
  // A browser that cannot tell which rows are near the screen gets all of them.
  const [isWhole, setIsWhole] = useState(() => typeof IntersectionObserver === "undefined");
  const queueRef = useRef<ReturnType<typeof typesetQueue> | undefined>(undefined);

  /** For a row that is still plain text. */
  const watch = useCallback((row: HTMLElement | null) => {
    if (row === null) {
      return;
    }
    const queue = (queueRef.current ??= typesetQueue((target) => {
      setDrawn((before) => new Set([...before, Number(target.dataset["row"])]));
    }));
    queue.watch(row);
    return () => {
      queue.unwatch(row);
    };
  }, []);

  useEffect(() => {
    const print = (): void => {
      // eslint-disable-next-line @eslint-react/dom-no-flush-sync -- the browser takes the page for printing as soon as this handler returns
      flushSync(() => {
        setIsWhole(true);
      });
    };
    globalThis.addEventListener("beforeprint", print);
    return () => {
      globalThis.removeEventListener("beforeprint", print);
    };
  }, []);

  return { drawn, isWhole, watch };
};
