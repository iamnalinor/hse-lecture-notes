import { type JSX, type ReactNode, useLayoutEffect, useRef, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";

import { CloseIcon } from "#web/shared/chat/icons.tsx";

const CLOSE_MS = 150;

const showDialog = (
  dialog: HTMLDialogElement,
  isReducedMotion: boolean,
  focusSelector: string,
): (() => void) | undefined => {
  const { dataset } = dialog;
  if (dialog.open) {
    dataset["state"] = "open";
    return undefined;
  }

  dialog.showModal();
  dialog.querySelector<HTMLElement>(focusSelector)?.focus({ preventScroll: true });
  if (isReducedMotion) {
    dataset["state"] = "open";
    return undefined;
  }

  let openFrame = 0;
  const firstFrame = requestAnimationFrame(() => {
    openFrame = requestAnimationFrame(() => {
      dataset["state"] = "open";
    });
  });
  return () => {
    cancelAnimationFrame(firstFrame);
    cancelAnimationFrame(openFrame);
  };
};

const noop = (): void => undefined;
const subscribeNever = (): (() => void) => noop;

/** False while rendering on the server and for the hydrating render; true on the client after that. */
const useIsClient = (): boolean =>
  useSyncExternalStore(
    subscribeNever,
    () => true,
    () => false,
  );

type ModalDialogProps = {
  readonly cardClassName?: string;
  readonly children: ReactNode;
  readonly initialFocusSelector?: string;
  readonly isOpen: boolean;
  readonly onClose: () => void;
  readonly title: string;
  readonly titleId: string;
};

/** Shared accessible top-layer modal dialog primitive with smooth fade and reduced-motion support. */
export const ModalDialog = ({
  cardClassName,
  children,
  initialFocusSelector = "button",
  isOpen,
  onClose,
  title,
  titleId,
}: ModalDialogProps): JSX.Element | null => {
  const ref = useRef<HTMLDialogElement>(null);
  const isClient = useIsClient();

  useLayoutEffect(() => {
    const dialog = ref.current;
    if (dialog === null) {
      return;
    }
    const isReducedMotion = globalThis.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (isOpen) {
      return showDialog(dialog, isReducedMotion, initialFocusSelector);
    }
    if (!dialog.open) {
      return;
    }

    const close = (): void => {
      dialog.close();
      delete dialog.dataset["state"];
    };
    if (isReducedMotion) {
      close();
      return;
    }

    dialog.dataset["state"] = "closing";
    const timer = globalThis.setTimeout(close, CLOSE_MS);
    return () => {
      clearTimeout(timer);
    };
  }, [initialFocusSelector, isClient, isOpen]);

  if (!isClient) {
    return null;
  }

  return createPortal(
    <dialog
      aria-hidden={!isOpen}
      aria-labelledby={titleId}
      className="ai-modal"
      inert={!isOpen}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.stopPropagation();
        }
      }}
      ref={ref}
    >
      <div aria-hidden="true" className="ai-modal-backdrop" onClick={onClose} />
      <div
        className={cardClassName === undefined ? "ai-modal-card" : `ai-modal-card ${cardClassName}`}
      >
        <button
          aria-label="Закрыть"
          className="ai-icon-btn ai-modal-x"
          onClick={onClose}
          type="button"
        >
          <CloseIcon />
        </button>
        <h2 id={titleId}>{title}</h2>
        {children}
      </div>
    </dialog>,
    document.body,
  );
};
