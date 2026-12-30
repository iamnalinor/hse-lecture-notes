import { useState } from "react";

import type { CodeLoginDialogState } from "./use-code-login.ts";

/**
What the card shows: the current login or, while the card fades out, the one just closed.
`content` is null once the card is off the screen.
*/
export const useShownLogin = (login: CodeLoginDialogState | null, isCheckOpen: boolean) => {
  const [isShown, setIsShown] = useState(false);
  // Each opening starts with empty cells, even one that interrupts the previous fade.
  const [opening, setOpening] = useState(0);
  const [content, setContent] = useState<CodeLoginDialogState | null>(null);
  // A browser check already on screen comes first: this dialog would cover it.
  if (!isShown && login !== null && !isCheckOpen) {
    setIsShown(true);
    setOpening(opening + 1);
  }
  if (isShown && login === null) {
    setIsShown(false);
  }
  const isOpen = isShown && login !== null;
  if (isOpen && content !== login) {
    setContent(login);
  }
  return {
    clearContent: () => {
      setContent(null);
    },
    content,
    isOpen,
    opening,
  };
};
