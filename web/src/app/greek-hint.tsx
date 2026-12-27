import { lazy, Suspense, useEffect, useState } from "react";
import { createPortal } from "react-dom";

import { FailureBoundary } from "#web/shared/ui/failure-boundary.tsx";

// Keep Floating UI out of the initial download.
const Popup = lazy(async () => {
  const { HintPopup } = await import("#web/shared/ui/hint.tsx");
  return { default: HintPopup };
});

const tappedLetter = (event: PointerEvent): HTMLElement | null => {
  return event.defaultPrevented ||
    event.pointerType === "mouse" ||
    !event.isPrimary ||
    !(event.target instanceof HTMLElement) ||
    !event.target.matches(".katex-html span[title]") ||
    event.target.closest("a, button, [data-ref], [data-preview-side]") !== null ||
    document.getSelection()?.isCollapsed === false
    ? null
    : event.target;
};

/** One listener for both the reader and the portalled chat. WebKit reports a tap as a mouse
click, but pointerup still knows its source. A swipe cancels the pointer before release. */
export const GreekHint = () => {
  const [letter, setLetter] = useState<HTMLElement | null>(null);
  useEffect(() => {
    const onRelease = (event: PointerEvent) => {
      setLetter(tappedLetter(event));
    };
    document.addEventListener("pointerup", onRelease);
    return () => {
      document.removeEventListener("pointerup", onRelease);
    };
  }, []);
  useEffect(() => {
    if (letter === null) {
      return;
    }
    const close = () => {
      setLetter(null);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") {
        return;
      }

      event.stopPropagation();
      close();
    };
    const observer = new MutationObserver(() => {
      if (!letter.isConnected) {
        close();
      }
    });
    observer.observe(document.body, { childList: true, subtree: true });
    const controller = new AbortController();
    const options = { capture: true, signal: controller.signal };
    document.addEventListener("pointerdown", close, options);
    document.addEventListener("keydown", escape, options);
    globalThis.addEventListener("scroll", close, options);
    return () => {
      observer.disconnect();
      controller.abort();
    };
  }, [letter]);
  return letter === null
    ? null
    : createPortal(
        <FailureBoundary fallback={() => null}>
          <Suspense fallback={null}>
            <Popup anchor={letter} isOpen>
              {letter.title}
            </Popup>
          </Suspense>
        </FailureBoundary>,
        document.body,
      );
};
