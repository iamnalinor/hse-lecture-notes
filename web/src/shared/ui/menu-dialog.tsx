import {
  type CSSProperties,
  type ReactNode,
  type RefObject,
  useEffect,
  useRef,
  useState,
} from "react";

/** Between the button and its menu. */
const GAP = 6;
/** Between the menu and the edge of the window. */
const EDGE = 12;
/** About five rows: with this much room the menu stays under its field and scrolls. */
const ENOUGH = 200;

type Place = CSSProperties & Record<`--${string}`, string>;

const px = (value: number): string => `${String(value)}px`;

/** Under a title: continues the text of the title, clamped to the window; flips above when too tight below. */
const underTitle = (box: DOMRect, height: number): Place => {
  const below = Math.max(0, innerHeight - Math.max(EDGE, box.bottom + GAP) - EDGE);
  const above = Math.max(0, Math.min(box.top, innerHeight) - GAP - EDGE);
  const isAbove = below < Math.min(height, ENOUGH) && above > below;
  const top = isAbove
    ? Math.max(EDGE, Math.min(box.top, innerHeight) - GAP - Math.min(height, above))
    : Math.max(EDGE, box.bottom + GAP);
  const room = isAbove ? Math.min(height, above) : Math.max(0, innerHeight - top - EDGE);
  return {
    "--menu-height": px(room),
    "--menu-left": px(Math.max(EDGE, box.left - 9)),
    "--menu-origin": isAbove ? "100%" : "0",
    "--menu-top": px(top),
  };
};

/** The border and the paddings above the first row. */
const INSET = 9;

/** The height of a list that does not fit: it ends on half a row, a sign that there is more below. */
const cut = (space: number, row: number): number =>
  row === 0 || space < INSET + row
    ? space
    : INSET + (Math.floor((space - INSET) / row - 0.5) + 0.5) * row;

/** At a field: as wide as the field, above it only when there is too little room below. */
const atField = (box: DOMRect, height: number, row: number): Place => {
  const below = Math.max(0, innerHeight - box.bottom - GAP - EDGE);
  const above = Math.max(0, Math.min(box.top, innerHeight) - GAP - EDGE);
  const isAbove = below < Math.min(height, ENOUGH) && above > below;
  const space = isAbove ? above : below;
  const room = height <= space ? height : cut(space, row);
  const top = isAbove
    ? Math.max(EDGE, Math.min(box.top, innerHeight) - GAP - room)
    : Math.max(EDGE, box.bottom + GAP);
  return {
    "--menu-height": px(room),
    "--menu-left": px(box.left),
    "--menu-origin": isAbove ? "100%" : "0",
    "--menu-top": px(top),
    "--menu-width": px(box.width),
  };
};

type Anchor = "field" | "title";

type MeasureArgs = {
  readonly anchor: Anchor;
  readonly button: HTMLButtonElement;
  readonly current: string;
  readonly dialog: HTMLDialogElement;
};

const measureMenu = ({ anchor, button, current, dialog }: MeasureArgs) => {
  const box = button.getBoundingClientRect();
  const isVisible = box.bottom > 0 && box.top < innerHeight;
  // The list has a height only once it is shown; the borders are outside of `scrollHeight`.
  const height = dialog.scrollHeight + dialog.offsetHeight - dialog.clientHeight;
  if (anchor === "title") {
    return { isVisible, place: underTitle(box, height) };
  }
  const row = dialog.querySelector<HTMLElement>(current)?.offsetHeight ?? 0;
  return { isVisible, place: atField(box, height, row) };
};

/** Where the menu opens, whether it is open, and how it closes. The focus goes to `current`, as in a native list. */
export const useMenuDialog = (anchor: Anchor, current: string) => {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const [place, setPlace] = useState<Place>({});
  const [isOpen, setIsOpen] = useState(false);

  useEffect(() => {
    const dialog = dialogRef.current;
    const button = buttonRef.current;
    if (!isOpen || dialog === null || button === null) {
      return;
    }
    // The browser keeps the scroll of the last time, so a list that fits only in part would open in the middle;
    // Firefox does not always scroll a focused row into view on its own after `scrollTop` is reset.
    dialog.scrollTop = 0;
    const item = dialog.querySelector<HTMLElement>(current);
    item?.focus();
    item?.scrollIntoView({ block: "nearest" });

    const syncPosition = () => {
      const next = measureMenu({ anchor, button, current, dialog });
      if (!next.isVisible) {
        dialog.close();
        setIsOpen(false);
        return;
      }
      setPlace(next.place);
    };
    const onScroll = (event: Event) => {
      if (event.target instanceof Node && dialog.contains(event.target)) {
        return;
      }
      syncPosition();
    };
    window.addEventListener("resize", syncPosition);
    window.addEventListener("scroll", onScroll, { capture: true, passive: true });
    return () => {
      window.removeEventListener("resize", syncPosition);
      window.removeEventListener("scroll", onScroll, { capture: true });
    };
  }, [anchor, current, isOpen]);

  // After a resize or page scroll shrinks the dialog, keep the focused option in view without fighting manual scroll.
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!isOpen || dialog === null) {
      return;
    }
    const active = document.activeElement;
    if (active instanceof HTMLElement && dialog.contains(active)) {
      active.scrollIntoView({ block: "nearest" });
    }
  }, [isOpen, place]);

  const open = () => {
    const button = buttonRef.current;
    const dialog = dialogRef.current;
    if (button === null || dialog === null) {
      return;
    }
    delete dialog.dataset["picked"];
    dialog.showModal();
    setPlace(measureMenu({ anchor, button, current, dialog }).place);
    setIsOpen(true);
  };
  const close = () => {
    dialogRef.current?.close();
    setIsOpen(false);
  };
  // Read by the styles on the spot, before `close()` starts the exit: a pick closes the menu without a fade.
  const pick = () => {
    dialogRef.current?.setAttribute("data-picked", "");
    close();
  };
  const onClosed = () => {
    // A queued `close` event from a previous close must not mark a reopened menu as closed.
    if (dialogRef.current?.open !== true) {
      setIsOpen(false);
    }
  };
  return { buttonRef, close, dialogRef, isOpen, onClosed, open, pick, place };
};

type Props = {
  readonly children: ReactNode;
  readonly dialogRef: RefObject<HTMLDialogElement | null>;
  readonly id: string;
  readonly label: string;
  readonly onClosed: () => void;
  readonly place: Place;
};

/**
The one menu of the site to pick from a list: on a laptop it drops from its button, on a phone it rises as a sheet
from the bottom, within reach of the thumb.
*/
export const MenuDialog = ({ children, dialogRef, id, label, onClosed, place }: Props) => (
  // The padding is on the inner box: a click on the dialog element itself is the backdrop. A scrollbar would push the
  // rows off the middle.
  <dialog
    aria-label={label}
    className="scrollbar-none overflow-y-auto overscroll-contain border border-rule bg-card p-0 text-ink shadow-[0_12px_32px_-16px_rgba(0,0,0,0.35)] max-sm:mx-0 max-sm:mt-auto max-sm:mb-0 max-sm:max-h-[78dvh] max-sm:w-full max-sm:max-w-none max-sm:rounded-t-xl max-sm:border-x-0 max-sm:border-b-0 sm:top-(--menu-top) sm:left-(--menu-left) sm:m-0 sm:max-h-(--menu-height,calc(100dvh-13rem)) sm:w-(--menu-width,24rem) sm:rounded-xl"
    data-sheet="menu"
    id={id}
    onClick={(event) => {
      if (event.target === event.currentTarget) {
        event.currentTarget.close();
      }
    }}
    onClose={onClosed}
    ref={dialogRef}
    style={place}
  >
    <div className="px-2 pt-0.5 pb-[max(0.125rem,env(safe-area-inset-bottom))] max-sm:pt-2">
      {children}
    </div>
  </dialog>
);

/** A row of the menu: the course picker and the select look the same. */
export const MENU_ROW =
  "flex min-h-9 items-center gap-3 rounded-md px-3 py-1.5 text-subhead text-ink transition-colors duration-150 hover:bg-wash pointer-coarse:min-h-11";
export const MENU_ROW_PICKED = "bg-wash font-semibold";
