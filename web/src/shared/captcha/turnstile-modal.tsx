import type { JSX } from "react";

import { ModalDialog } from "#web/shared/ui/modal-dialog.tsx";

import { TURNSTILE_HOST_ID } from "./captcha-hooks.ts";

export const TurnstileModal = ({
  cancelTurnstile,
  turnstileOpen,
}: {
  readonly cancelTurnstile: () => void;
  readonly turnstileOpen: boolean;
}): JSX.Element | null => (
  <ModalDialog
    isOpen={turnstileOpen}
    onClose={cancelTurnstile}
    title="Подтверди, что ты не бот"
    titleId="ai-ts-title"
  >
    <div id={TURNSTILE_HOST_ID} />
  </ModalDialog>
);
