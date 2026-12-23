import { type RefObject, useCallback, useEffect, useId, useRef, useState } from "react";
import { Link, useLocation } from "react-router";

import { COURSES, lecturerName } from "#web/domain/courses.ts";
import { paths } from "#web/domain/paths.ts";

const NAV_ITEM =
  "flex min-h-10 items-center rounded-md px-3 py-1 text-subhead whitespace-nowrap text-muted no-underline transition-colors hover:text-ink focus-visible:-outline-offset-2";

const CLOSE_DELAY_MS = 140;

const Chevron = ({ isOpen }: { readonly isOpen: boolean }) => (
  <svg
    aria-hidden="true"
    className={`size-3.5 transition-transform duration-150 ${isOpen ? "rotate-180" : ""}`}
    fill="none"
    stroke="currentColor"
    strokeLinecap="round"
    strokeLinejoin="round"
    strokeWidth="2"
    viewBox="0 0 16 16"
  >
    <path d="M4 6l4 4 4-4" />
  </svg>
);

const useMenuDismiss = (
  isOpen: boolean,
  refs: {
    readonly box: RefObject<HTMLDivElement | null>;
    readonly button: RefObject<HTMLButtonElement | null>;
  },
  onClose: () => void,
): void => {
  useEffect(() => {
    if (!isOpen) {
      return;
    }
    const onPointerDown = (event: PointerEvent): void => {
      if (event.target instanceof Node && refs.box.current?.contains(event.target) !== true) {
        onClose();
      }
    };
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== "Escape") {
        return;
      }

      onClose();
      if (refs.box.current?.contains(document.activeElement) !== true) {
        return;
      }

      event.preventDefault();
      refs.button.current?.focus();
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [isOpen, onClose, refs.box, refs.button]);
};

const useHoverTimer = (onClose: () => void) => {
  const timerRef = useRef<null | ReturnType<typeof setTimeout>>(null);
  const cancel = useCallback((): void => {
    if (timerRef.current === null) {
      return;
    }

    clearTimeout(timerRef.current);
    timerRef.current = null;
  }, []);
  const schedule = useCallback((): void => {
    cancel();
    timerRef.current = setTimeout(onClose, CLOSE_DELAY_MS);
  }, [cancel, onClose]);
  useEffect(() => cancel, [cancel]);
  return { cancel, schedule };
};

const CourseLinks = ({
  activeId,
  onPick,
}: {
  readonly activeId: string | undefined;
  readonly onPick: () => void;
}) => (
  <ul className="m-0 list-none space-y-0.5 rounded-xl border border-rule bg-card p-1.5 shadow-[0_12px_24px_-16px_rgba(0,0,0,0.35)]">
    {COURSES.map((course) => {
      const isCurrent = activeId === course.id;
      return (
        <li key={course.id}>
          <Link
            aria-current={isCurrent ? "page" : undefined}
            className={`flex min-h-11 flex-col justify-center rounded-lg px-3 py-2 no-underline transition-colors hover:bg-wash ${
              isCurrent ? "bg-wash" : ""
            }`}
            onClick={onPick}
            to={paths.course(course.id)}
          >
            <span className="text-subhead font-semibold text-ink">{course.name}</span>
            <span className="text-caption text-muted">{lecturerName(course)}</span>
          </Link>
        </li>
      );
    })}
  </ul>
);

const CoursesPopover = ({
  activeId,
  id,
  isOpen,
  onFocus,
  onPick,
  popoverRef,
}: {
  readonly activeId: string | undefined;
  readonly id: string;
  readonly isOpen: boolean;
  readonly onFocus: () => void;
  readonly onPick: () => void;
  readonly popoverRef: RefObject<HTMLDivElement | null>;
}) => (
  <div
    aria-hidden={!isOpen}
    className="absolute top-full left-0 z-50 w-72 pt-1.5"
    data-popover=""
    data-state={isOpen ? "open" : "closed"}
    id={id}
    inert={!isOpen}
    onFocus={onFocus}
    ref={popoverRef}
  >
    <CourseLinks activeId={activeId} onPick={onPick} />
  </div>
);

/** Compact «Курсы ▾» dropdown: opens on hover (mouse) or tap/click so the top bar stays uncrowded. */
export const CoursesMenu = () => {
  const [open, setOpen] = useState<"click" | "hover" | null>(null);
  const isOpen = open !== null;
  const { pathname } = useLocation();
  const boxRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const menuId = useId();

  const close = useCallback((): void => {
    setOpen(null);
  }, []);
  const closeHover = useCallback((): void => {
    if (popoverRef.current?.contains(document.activeElement) !== true) {
      setOpen(null);
    }
  }, []);
  const hover = useHoverTimer(closeHover);

  const activeCourse = COURSES.find(
    (course) => pathname === `/${course.id}` || pathname.startsWith(`/${course.id}/`),
  );

  useMenuDismiss(isOpen, { box: boxRef, button: buttonRef }, close);

  return (
    <div
      className="relative hidden @3xl:block"
      onBlur={(event) => {
        if (
          event.relatedTarget instanceof Node &&
          !event.currentTarget.contains(event.relatedTarget)
        ) {
          close();
        }
      }}
      onPointerEnter={(event) => {
        if (event.pointerType !== "mouse") {
          return;
        }

        hover.cancel();
        setOpen((mode) => mode ?? "hover");
      }}
      onPointerLeave={(event) => {
        if (
          open === "hover" &&
          event.pointerType === "mouse" &&
          popoverRef.current?.contains(document.activeElement) !== true
        ) {
          hover.schedule();
        }
      }}
      ref={boxRef}
    >
      <button
        aria-controls={menuId}
        aria-expanded={isOpen}
        className={`${NAV_ITEM} hit-44 relative cursor-pointer gap-1.5 ${
          activeCourse !== undefined || isOpen ? "bg-wash font-semibold text-ink" : ""
        }`}
        onClick={() => {
          hover.cancel();
          setOpen((mode) => (mode === "click" ? null : "click"));
        }}
        ref={buttonRef}
        type="button"
      >
        <span>{activeCourse === undefined ? "Курсы" : activeCourse.short}</span>
        <Chevron isOpen={isOpen} />
      </button>
      <CoursesPopover
        activeId={activeCourse?.id}
        id={menuId}
        isOpen={isOpen}
        onFocus={hover.cancel}
        onPick={close}
        popoverRef={popoverRef}
      />
    </div>
  );
};
