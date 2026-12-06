import { type JSX, useEffect, useRef } from "react";

import { CHAT_WIDTH_STORAGE_KEY, restoreStoredChatWidth } from "../stored-width.ts";

const DRAG_THRESHOLD_PX = 3;

const root = (): HTMLElement => document.documentElement;
const applyWidth = (width: number): void => {
  const bounded = Math.round(Math.max(320, Math.min(720, window.innerWidth * 0.55, width)));
  root().style.setProperty("--chat-preferred-width", `${bounded}px`);
};

const resetWidth = (): void => {
  root().style.removeProperty("--chat-preferred-width");
  try {
    localStorage.removeItem(CHAT_WIDTH_STORAGE_KEY);
  } catch {
    // The CSS default still applies on the current page.
  }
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
  const dragRef = useRef({ offset: 0, startX: 0, moved: false });
  const previousClickCanResetRef = useRef(false);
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
      onClick={(event) => {
        const { moved } = dragRef.current;
        const canReset = !moved && event.detail > 0;
        // The browser can count a drag as a click. Reset only after two clicks without dragging.
        if (canReset && event.detail > 1 && previousClickCanResetRef.current) {
          resetWidth();
        }
        previousClickCanResetRef.current = canReset;
      }}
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
        if (dragRef.current.moved) {
          saveWidth();
        }
      }}
      onPointerDown={(event) => {
        if (event.button !== 0 || !event.isPrimary) {
          return;
        }
        const left =
          event.currentTarget.parentElement?.getBoundingClientRect().left ?? event.clientX;
        dragRef.current = { offset: event.clientX - left, startX: event.clientX, moved: false };
        event.currentTarget.setPointerCapture(event.pointerId);
        root().classList.add("ai-resizing");
      }}
      onPointerMove={(event) => {
        const drag = dragRef.current;
        if (
          !event.currentTarget.hasPointerCapture(event.pointerId) ||
          (!drag.moved && Math.abs(event.clientX - drag.startX) < DRAG_THRESHOLD_PX)
        ) {
          return;
        }
        drag.moved = true;
        applyWidth(root().clientWidth - event.clientX + drag.offset);
      }}
      title="Потяни границу или используй стрелки ← →. Двойной клик или Home — сбросить ширину"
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
