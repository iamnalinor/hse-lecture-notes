import { useEffect } from "react";
import { useNavigate } from "react-router";

import type { LectureEntry } from "#web/domain/schemas.ts";

import { NO_DOCUMENT_BACK } from "#web/domain/navigation.ts";
import { paths } from "#web/domain/paths.ts";
import { isTyping } from "#web/shared/ui/is-typing.ts";

/** A wide formula or code block in focus scrolls with the same keys. */
const isInsideScroller = (target: Element): boolean => {
  for (let el: Element | null = target; el !== null; el = el.parentElement) {
    if (el.scrollWidth > el.clientWidth && /auto|scroll/u.test(getComputedStyle(el).overflowX)) {
      return true;
    }
  }
  return false;
};

/** Focus is on the page itself or in its text: the chat, menus and dialogs use the arrows themselves. */
const isOnPage = (target: EventTarget | null): boolean =>
  target instanceof Element &&
  (target === document.body || (target.closest("main") !== null && !isInsideScroller(target))) &&
  !isTyping(target) &&
  document.querySelector("dialog[open]") === null;

const isPlainPress = (event: KeyboardEvent): boolean =>
  !event.defaultPrevented &&
  !event.repeat &&
  !event.altKey &&
  !event.ctrlKey &&
  !event.metaKey &&
  !event.shiftKey;

/** ← and → open the previous and the next lecture of the course. */
export const useArrowKeys = (
  course: string,
  prev: LectureEntry | undefined,
  next: LectureEntry | undefined,
): void => {
  const navigate = useNavigate();
  const prevId = prev?.weekId;
  const nextId = next?.weekId;
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      const weekId = { ArrowLeft: prevId, ArrowRight: nextId }[event.key];
      if (weekId === undefined || !isPlainPress(event) || !isOnPage(event.target)) {
        return;
      }
      event.preventDefault();
      void navigate(paths.lecture(course, weekId), { state: NO_DOCUMENT_BACK });
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [course, navigate, nextId, prevId]);
};
