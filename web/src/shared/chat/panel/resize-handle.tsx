import { type JSX, useEffect, useRef } from "react";

import { CHAT_WIDTH_STORAGE_KEY, restoreStoredChatWidth } from "../stored-width.ts";

const DEFAULT_WIDTH = 440;

const root = (): HTMLElement => document.documentElement;
const applyWidth = (width: number): void => {
  const bounded = Math.round(Math.max(320, Math.min(720, window.innerWidth * 0.55, width)));
  root().style.setProperty("--chat-preferred-width", `${bounded}px`);
};

const resetWidth = (): void => {
  applyWidth(DEFAULT_WIDTH);
  saveWidth();
};

const saveWidth = (): void => {
  try {
    localStorage.setItem(
      CHAT_WIDTH_STORAGE_KEY,
      root().style.getPropertyValue("--chat-preferred-width"),
    );
  } catch {
    // The current page still keeps the chosen width when storage is unavailable.
  }
};

export const ChatResizeHandle = (): JSX.Element => {
  const offsetRef = useRef(0);
  useEffect(() => {
    restoreStoredChatWidth();
    return () => {
      root().classList.remove("ai-resizing");
    };
  }, []);

  return (
    <button
      aria-label="Изменить ширину чата"
      className="ai-resize"
      onDoubleClick={resetWidth}
      onKeyDown={(event) => {
        if (event.key === "Home") {
          event.preventDefault();
          resetWidth();
          return;
        }
        if (!(event.key === "ArrowLeft" || event.key === "ArrowRight")) {
          return;
        }

        event.preventDefault();
        const panel = event.currentTarget.parentElement;
        if (panel === null) {
          return;
        }
        const width = panel.getBoundingClientRect().width;
        applyWidth(width + (event.key === "ArrowLeft" ? 24 : -24));
        saveWidth();
      }}
      onLostPointerCapture={() => {
        root().classList.remove("ai-resizing");
        saveWidth();
      }}
      onPointerDown={(event) => {
        if (event.button !== 0 || !event.isPrimary) {
          return;
        }
        const left =
          event.currentTarget.parentElement?.getBoundingClientRect().left ?? event.clientX;
        offsetRef.current = event.clientX - left;
        event.currentTarget.setPointerCapture(event.pointerId);
        root().classList.add("ai-resizing");
      }}
      onPointerMove={(event) => {
        if (event.currentTarget.hasPointerCapture(event.pointerId)) {
          applyWidth(root().clientWidth - event.clientX + offsetRef.current);
        }
      }}
      title="Потяните границу, чтобы изменить ширину (двойной клик — сбросить)"
      type="button"
    >
      <span aria-hidden="true" className="ai-resize-dots">
        <i />
        <i />
        <i />
      </span>
    </button>
  );
};
