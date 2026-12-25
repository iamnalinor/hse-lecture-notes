import {
  type RefObject,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { Link } from "react-router";

const NAV_ITEM =
  "flex min-h-10 items-center rounded-md px-3 py-1 text-subhead whitespace-nowrap text-muted no-underline transition-colors hover:text-ink focus-visible:-outline-offset-2";

const CLOSE_DELAY_MS = 140;

/** Fired on `window` when a menu opens: the open one of the bar closes and cancels the event to say so. */
const OPEN_EVENT = "nav-menu-open";

/**
Only one menu of the bar is open. The old one fades out as usual; the new one, `data-switched`, waits for that
before it fades in (`app.css`). Layout effects: the wait must be set before the new menu is painted.
*/
const useSingleOpen = (
  isOpen: boolean,
  popoverRef: RefObject<HTMLDivElement | null>,
  onOther: () => void,
): void => {
  useLayoutEffect(() => {
    if (!isOpen) {
      return;
    }

    const event = new CustomEvent(OPEN_EVENT, { cancelable: true, detail: popoverRef.current });
    const isSwitched = !globalThis.dispatchEvent(event);
    popoverRef.current?.toggleAttribute("data-switched", isSwitched);
  }, [isOpen, popoverRef]);
  useLayoutEffect(() => {
    if (!isOpen) {
      return;
    }
    const onOpen = (event: Event): void => {
      if (!(event instanceof CustomEvent) || event.detail === popoverRef.current) {
        return;
      }

      event.preventDefault();
      onOther();
    };
    globalThis.addEventListener(OPEN_EVENT, onOpen);
    return () => {
      globalThis.removeEventListener(OPEN_EVENT, onOpen);
    };
  }, [isOpen, onOther, popoverRef]);
};

const Chevron = () => (
  <svg
    aria-hidden="true"
    className="size-3.5"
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

export type NavMenuItem = {
  readonly caption: string;
  readonly id: string;
  readonly isCurrent: boolean;
  readonly title: string;
  readonly to: string;
};

const MenuLinks = ({
  items,
  onPick,
}: {
  readonly items: readonly NavMenuItem[];
  readonly onPick: () => void;
}) => (
  <ul className="m-0 list-none space-y-0.5 rounded-xl border border-rule bg-card p-1.5 shadow-[0_12px_24px_-16px_rgba(0,0,0,0.35)]">
    {items.map((item) => (
      <li key={item.id}>
        <Link
          aria-current={item.isCurrent ? "page" : undefined}
          className={`flex min-h-11 flex-col justify-center rounded-lg px-3 py-2 no-underline transition-colors hover:bg-wash ${
            item.isCurrent ? "bg-wash" : ""
          }`}
          onClick={onPick}
          to={item.to}
        >
          <span className="text-subhead font-semibold text-ink">{item.title}</span>
          <span className="text-caption text-muted">{item.caption}</span>
        </Link>
      </li>
    ))}
  </ul>
);

const MenuPopover = ({
  id,
  isOpen,
  items,
  onFocus,
  onPick,
  popoverRef,
}: {
  readonly id: string;
  readonly isOpen: boolean;
  readonly items: readonly NavMenuItem[];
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
    <MenuLinks items={items} onPick={onPick} />
  </div>
);

const MenuButton = ({
  buttonRef,
  isHighlighted,
  isOpen,
  label,
  menuId,
  onClick,
}: {
  readonly buttonRef: RefObject<HTMLButtonElement | null>;
  readonly isHighlighted: boolean;
  readonly isOpen: boolean;
  readonly label: string;
  readonly menuId: string;
  readonly onClick: () => void;
}) => (
  <button
    aria-controls={menuId}
    aria-expanded={isOpen}
    className={`${NAV_ITEM} hit-44 relative cursor-pointer gap-1.5 ${
      isHighlighted ? "bg-wash font-semibold text-ink" : ""
    }`}
    onClick={onClick}
    ref={buttonRef}
    type="button"
  >
    <span>{label}</span>
    <Chevron />
  </button>
);

/** Compact «Раздел ▾» dropdown of the top bar: opens on hover (mouse) or tap/click so the bar stays uncrowded. */
export const NavMenu = ({
  isActive,
  items,
  label,
}: {
  readonly isActive: boolean;
  readonly items: readonly NavMenuItem[];
  readonly label: string;
}) => {
  const [open, setOpen] = useState<"click" | "hover" | null>(null);
  const isOpen = open !== null;
  const boxRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const menuId = useId();

  const closeHover = useCallback((): void => {
    if (popoverRef.current?.contains(document.activeElement) !== true) {
      setOpen(null);
    }
  }, []);
  const hover = useHoverTimer(closeHover);
  const close = useCallback((): void => {
    hover.cancel();
    setOpen(null);
  }, [hover]);
  useMenuDismiss(isOpen, { box: boxRef, button: buttonRef }, close);
  useSingleOpen(isOpen, popoverRef, close);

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
      <MenuButton
        buttonRef={buttonRef}
        isHighlighted={isActive || isOpen}
        isOpen={isOpen}
        label={label}
        menuId={menuId}
        onClick={() => {
          hover.cancel();
          setOpen((mode) => (mode === "click" ? null : "click"));
        }}
      />
      <MenuPopover
        id={menuId}
        isOpen={isOpen}
        items={items}
        onFocus={hover.cancel}
        onPick={close}
        popoverRef={popoverRef}
      />
    </div>
  );
};
