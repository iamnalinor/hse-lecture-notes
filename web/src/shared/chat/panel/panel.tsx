import { useQueryClient } from "@tanstack/react-query";
import { type AnimationEvent, type JSX, useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useNavigate } from "react-router";

import { labelIndexQuery } from "#web/api/queries.ts";
import { isOtherPage, paths } from "#web/domain/paths.ts";
import { findMaterialTarget, openTargetDetails } from "#web/shared/ui/dom.ts";
import { flashTarget } from "#web/shared/ui/flash-target.ts";
import { useIsMatching } from "#web/shared/ui/use-is-matching.ts";
import { useStableCallback } from "#web/shared/ui/use-stable-callback.ts";

import { ChatComposer } from "../composer/composer.tsx";
import { AlertIcon } from "../icons.tsx";
import { ChatLog } from "../messages/log.tsx";
import { isMaterialLink } from "../messages/markdown-parse.ts";
import { ChatRefPreview } from "../messages/ref-preview.tsx";
import { entranceStyle } from "../open-state.ts";
import { useChat } from "../session/context.tsx";
import { ChatPanelHeader } from "./parts.tsx";
import { ChatResizeHandle } from "./resize-handle.tsx";
import { useChatAutoScroll } from "./use-auto-scroll.ts";
import { focusHeaderChatButton, type FocusOrigin, useMobileFocus } from "./use-mobile-focus.ts";

const isMobileViewport = (): boolean => globalThis.window.matchMedia("(max-width: 720px)").matches;
const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)";
const isReducedMotion = (): boolean => globalThis.window.matchMedia(REDUCED_MOTION_QUERY).matches;

const highlightTargetBlock = (target: Element): void => {
  openTargetDetails(target);
  const { top, bottom } = target.getBoundingClientRect();
  // Distant offscreen blocks get their real heights during layout, which moves a smooth scroll's endpoint.
  const isOffscreen = top >= globalThis.innerHeight || bottom <= 0;
  target.scrollIntoView({
    behavior: isOffscreen || isReducedMotion() ? "instant" : "smooth",
    block: "center",
  });
  flashTarget(target, "ai-flash-block", 1600);
};

type EscHandlerDeps = {
  readonly closeHistory: () => void;
  readonly handleClose: () => void;
  readonly historyOpen: boolean;
  readonly isOpen: boolean;
  readonly turnstileOpen: boolean;
};

const usePanelEscapeKey = (deps: EscHandlerDeps): void => {
  const onKeyDown = useStableCallback((event: KeyboardEvent): void => {
    if (
      event.key !== "Escape" ||
      deps.turnstileOpen ||
      document.querySelector("dialog[open]") !== null
    ) {
      return;
    }
    if (deps.historyOpen) {
      deps.closeHistory();
    } else if (deps.isOpen) {
      deps.handleClose();
    }
  });
  useEffect(() => {
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [onKeyDown]);
};

const useMaterialNavigation = (course: string) => {
  const client = useQueryClient();
  const navigate = useNavigate();
  return useCallback(
    async (anchor: string): Promise<boolean> => {
      if (isMaterialLink(anchor)) {
        await navigate(anchor);
        return true;
      }
      const origin = globalThis.location.pathname;
      const index = await client.query(labelIndexQuery);
      const label = index[course]?.[anchor];
      if (label === undefined || globalThis.location.pathname !== origin) {
        return false;
      }

      await navigate(paths.lecture(course, label.weekId, anchor));
      return true;
    },
    [client, course, navigate],
  );
};

const useJumpToBlock = (chat: ReturnType<typeof useChat>) => {
  const { isOpen, closeForSource } = chat;
  const { course, docId } = chat.docContext;
  const documentPath = paths.lecture(course, docId);
  const hasNavigated = useMaterialNavigation(course);
  const pendingRef = useRef<Element | null>(null);
  useEffect(() => {
    const target = pendingRef.current;
    if (isOpen || target === null) {
      return;
    }
    const frame = globalThis.requestAnimationFrame(() => {
      pendingRef.current = null;
      highlightTargetBlock(target);
    });
    return () => {
      globalThis.cancelAnimationFrame(frame);
    };
  }, [isOpen]);

  return useCallback(
    async (blockId: string): Promise<void> => {
      const hashAt = blockId.indexOf("#");
      const anchor =
        hashAt > 0 && !isOtherPage(documentPath, blockId.slice(0, hashAt))
          ? blockId.slice(hashAt + 1)
          : blockId;
      const target = isMaterialLink(anchor) ? null : findMaterialTarget(anchor, docId);
      if (target === null) {
        if ((await hasNavigated(anchor)) && isMobileViewport()) {
          closeForSource();
        }
        return;
      }
      if (isMobileViewport()) {
        pendingRef.current = target;
        closeForSource();
        return;
      }
      highlightTargetBlock(target);
    },
    [docId, documentPath, closeForSource, hasNavigated],
  );
};

/** Preserve the chat scroll position when opening a source link.
Read `readingSource` while the panel is closed because reopening it ends the visit. */
const useFollowSource = (
  chat: ReturnType<typeof useChat>,
  scrollerRef: React.RefObject<HTMLDivElement | null>,
  restorePosition: (top: number) => void,
) => {
  const scrollTopRef = useRef(0);
  const wasReadingRef = useRef(false);
  const restore = useStableCallback(restorePosition);
  const jumpToBlock = useJumpToBlock(chat);
  const { isOpen, readingSource: isReadingSource } = chat;
  useEffect(() => {
    if (!isOpen) {
      wasReadingRef.current = isReadingSource;
      return;
    }
    if (!wasReadingRef.current) {
      return;
    }
    wasReadingRef.current = false;
    const frame = globalThis.requestAnimationFrame(() => {
      restore(scrollTopRef.current);
    });
    return () => {
      globalThis.cancelAnimationFrame(frame);
    };
  }, [isOpen, isReadingSource, restore]);
  const [attempt, setAttempt] = useState<null | { threadId: null | string; failed: boolean }>(null);
  if (attempt !== null && attempt.threadId !== chat.activeThreadId) {
    setAttempt(null);
  }
  const followSource = useStableCallback(async (blockId: string): Promise<void> => {
    scrollTopRef.current = scrollerRef.current?.scrollTop ?? 0;
    const current = { threadId: chat.activeThreadId, failed: false };
    setAttempt(current);
    try {
      await jumpToBlock(blockId);
    } catch {
      // An older request may fail after a successful jump or a switch to another thread.
      setAttempt((latest) => (latest === current ? { ...current, failed: true } : latest));
    }
  });
  return { followSource, failed: attempt?.failed === true };
};

/** Props of a panel that mounts mid-opening (`entranceStyle`); dropped once played, as the keyframes would
override the closing transition. */
const usePanelEntrance = (isOpen: boolean) => {
  const [style, setStyle] = useState(entranceStyle);
  const isReduced = useIsMatching(REDUCED_MOTION_QUERY);
  // Closed mid-entrance (Esc right after opening): drop the keyframes now, so the closing transition runs at once.
  // Under reduced motion they never play, so nothing would drop them later.
  if (style !== null && (!isOpen || isReduced)) {
    setStyle(null);
  }
  return {
    className: style === null ? "ai-panel" : "ai-panel ai-panel-enter",
    onAnimationEnd: (event: AnimationEvent<HTMLElement>) => {
      if (event.target === event.currentTarget) {
        setStyle(null);
      }
    },
    style: style ?? undefined,
  };
};

const SourceError = () => (
  <div className="ai-error-row mx-5 mb-2 max-[720px]:mx-4" role="alert">
    <AlertIcon />
    <div>
      Не удалось открыть источник.
      <div className="ai-error-detail">Нажми на ссылку еще раз.</div>
    </div>
  </div>
);

/** Exact `.ai-panel` right-side drawer + Turnstile modal from prototype.html. */
export const ChatPanel = ({
  takeSelectionOrigin,
}: {
  readonly takeSelectionOrigin?: FocusOrigin;
}): JSX.Element | null => {
  const chat = useChat();
  const [historyOpen, setHistoryOpen] = useState(false);
  const [panelEl, setPanelEl] = useState<HTMLElement | null>(null);
  const entrance = usePanelEntrance(chat.isOpen);
  const scrollerRef = useRef<HTMLDivElement | null>(null);

  useMobileFocus(chat.isOpen, panelEl, takeSelectionOrigin);
  const handleClose = useCallback((): void => {
    setHistoryOpen(false);
    chat.close();
    if (!isMobileViewport()) {
      focusHeaderChatButton();
    }
  }, [chat]);

  usePanelEscapeKey({
    closeHistory: () => {
      setHistoryOpen(false);
    },
    handleClose,
    historyOpen,
    isOpen: chat.isOpen,
    turnstileOpen: chat.turnstileOpen,
  });
  const restorePosition = useChatAutoScroll(scrollerRef, {
    messages: chat.messages,
    isLoading: chat.isThreadLoading,
  });
  const { followSource, failed } = useFollowSource(chat, scrollerRef, restorePosition);

  if (!chat.isConfigured) {
    return null;
  }

  return (
    <>
      {createPortal(
        <aside
          aria-label="Чат с ИИ"
          {...entrance}
          id="ai-panel"
          inert={!chat.isOpen}
          ref={setPanelEl}
          tabIndex={-1}
        >
          <ChatResizeHandle />
          <ChatPanelHeader
            historyOpen={historyOpen}
            onClose={handleClose}
            onToggleHistory={() => {
              setHistoryOpen((prev) => !prev);
            }}
          />
          <div className="ai-scroll" ref={scrollerRef}>
            <div aria-live="polite" className="ai-log">
              <ChatLog onJumpToBlock={followSource} />
            </div>
          </div>
          {failed && <SourceError />}
          <ChatComposer />
        </aside>,
        document.body,
      )}
      {chat.isOpen && (
        <ChatRefPreview
          key={JSON.stringify([chat.docContext.course, chat.docContext.docId, chat.activeThreadId])}
          onJumpToBlock={followSource}
          panelElement={panelEl}
        />
      )}
    </>
  );
};
