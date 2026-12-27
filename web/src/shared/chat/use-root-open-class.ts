import { useEffect, useRef } from "react";

import { holdReadingPlace } from "./hold-reading-place.ts";
import { useKeyboardInset } from "./use-keyboard-inset.ts";

/**
Also used by the shell (`shell/chat-shell.tsx`), so the page makes room for the panel before the chat code is there.
Called for a panel that is open from its first render too, a chat left open before a reload: the reading place
is kept whenever the layout changes, here and nowhere else.
*/
export const useRootOpenClassSync = (isOpen: boolean): void => {
  const savedScrollYRef = useRef<null | { url: string; y: number }>(null);
  useKeyboardInset(isOpen);

  useEffect(() => {
    const root = document.documentElement;
    if (root.classList.contains("ai-open") !== isOpen) {
      holdReadingPlace();
      root.classList.toggle("ai-open", isOpen);
    }
    if (isOpen) {
      if (
        globalThis.window.matchMedia("(max-width: 720px)").matches &&
        savedScrollYRef.current === null
      ) {
        savedScrollYRef.current = { url: globalThis.location.href, y: globalThis.scrollY };
      }
      return;
    }
    if (savedScrollYRef.current === null) {
      return;
    }
    const saved = savedScrollYRef.current;
    savedScrollYRef.current = null;
    if (
      saved.url === globalThis.location.href &&
      globalThis.window.matchMedia("(max-width: 720px)").matches
    ) {
      globalThis.window.scrollTo(0, saved.y);
    }
  }, [isOpen]);

  useEffect(
    () => () => {
      document.documentElement.classList.remove("ai-open");
    },
    [],
  );
};
