import { type JSX, useLayoutEffect, useRef } from "react";
import { createPortal } from "react-dom";

import { CloseIcon } from "#web/shared/chat/icons.tsx";

import { TURNSTILE_HOST_ID } from "./captcha-hooks.ts";

const CLOSE_MS = 150;

const showDialog = (
  dialog: HTMLDialogElement,
  isReducedMotion: boolean,
): (() => void) | undefined => {
  const { dataset } = dialog;
  if (dialog.open) {
    dataset["state"] = "open";
    return undefined;
  }

  dialog.showModal();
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

export const TurnstileModal = ({
  cancelTurnstile,
  turnstileOpen,
}: {
  readonly cancelTurnstile: () => void;
  readonly turnstileOpen: boolean;
}): JSX.Element => {
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const dialog = ref.current;
    if (dialog === null) {
      return;
    }
    const isReducedMotion = globalThis.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (turnstileOpen) {
      return showDialog(dialog, isReducedMotion);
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
  }, [turnstileOpen]);
  return createPortal(
    <dialog
      aria-hidden={!turnstileOpen}
      aria-labelledby="ai-ts-title"
      className="ai-modal"
      inert={!turnstileOpen}
      onCancel={(event) => {
        event.preventDefault();
        cancelTurnstile();
      }}
      onKeyDown={undefined}
      ref={ref}
    >
      <div aria-hidden="true" className="ai-modal-backdrop" onClick={cancelTurnstile} />
      <div className="ai-modal-card">
        <button
          aria-label="Закрыть"
          className="ai-icon-btn ai-modal-x"
          onClick={cancelTurnstile}
          type="button"
        >
          <CloseIcon />
        </button>
        <h2 id="ai-ts-title">Подтверди, что ты не бот</h2>
        <div id={TURNSTILE_HOST_ID} />
      </div>
    </dialog>,
    document.body,
  );
};
