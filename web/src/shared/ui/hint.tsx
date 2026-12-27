import { autoUpdate, flip, offset, shift, useFloating } from "@floating-ui/react-dom";
import { type ReactNode, useEffect, useEffectEvent, useId, useLayoutEffect, useState } from "react";

type Props = {
  readonly children: ReactNode;
  readonly className: string;
  /** The name of the button when nothing in it can be read out; otherwise the tooltip describes it. */
  readonly label?: string;
  readonly tip: ReactNode;
};

/** A press outside the button or Escape closes the tooltip. */
const useClosing = (isOpen: boolean, button: HTMLElement | null, onClose: () => void) => {
  const close = useEffectEvent(onClose);
  useEffect(() => {
    if (!isOpen) {
      return;
    }
    const outside = (event: PointerEvent) => {
      if (event.target instanceof Node && button?.contains(event.target) === false) {
        close();
      }
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        close();
      }
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [isOpen, button]);
};

/** Shared by buttons and the visible glyphs in KaTeX, which cannot contain interactive controls. */
export const HintPopup = ({
  anchor,
  children,
  id,
  isOpen,
}: {
  readonly anchor: HTMLElement | null;
  readonly children: ReactNode;
  readonly id?: string;
  readonly isOpen: boolean;
}) => {
  const [tip, setTip] = useState<HTMLElement | null>(null);
  const { floatingStyles, update } = useFloating({
    elements: { floating: tip, reference: anchor },
    middleware: [offset(8), flip(), shift({ padding: 8 })],
    open: isOpen,
    placement: "top",
    strategy: "fixed",
  });
  useLayoutEffect(() => {
    return isOpen && anchor !== null && tip !== null ? autoUpdate(anchor, tip, update) : undefined;
  }, [isOpen, anchor, tip, update]);
  return (
    <span
      aria-hidden={!isOpen}
      className="pointer-events-none z-50 max-w-64 rounded-lg bg-ink px-3 py-2 text-left text-footnote/snug font-normal whitespace-normal text-paper shadow-lg"
      data-popover=""
      data-state={isOpen ? "open" : "closed"}
      id={id}
      ref={setTip}
      role="tooltip"
      style={floatingStyles}
    >
      {children}
    </span>
  );
};

/**
Something with a tooltip, on hover, on a tap or from the keyboard. It sits above a stretched row link
(`relative z-10`), or the link would take the hover; the tooltip is `fixed`, so the table's scroll box does not cut
it off.
*/
export const Hint = ({ children, className, label, tip: text }: Props) => {
  const [shownBy, setShownBy] = useState<"click" | "hover" | null>(null);
  const isOpen = shownBy !== null;
  const tipId = useId();
  const [button, setButton] = useState<HTMLElement | null>(null);
  useClosing(isOpen, button, () => {
    setShownBy(null);
  });
  return (
    <>
      <button
        aria-controls={tipId}
        aria-describedby={label === undefined ? tipId : undefined}
        aria-expanded={isOpen}
        aria-label={label}
        className={`relative z-10 cursor-pointer ${className}`}
        onBlur={() => {
          setShownBy(null);
        }}
        onClick={() => {
          setShownBy(shownBy === "click" ? null : "click");
        }}
        onPointerEnter={(event) => {
          if (shownBy === null && event.pointerType === "mouse") {
            setShownBy("hover");
          }
        }}
        onPointerLeave={() => {
          if (shownBy === "hover") {
            setShownBy(null);
          }
        }}
        ref={setButton}
        type="button"
      >
        {children}
      </button>
      <HintPopup anchor={button} id={tipId} isOpen={isOpen}>
        {text}
      </HintPopup>
    </>
  );
};
