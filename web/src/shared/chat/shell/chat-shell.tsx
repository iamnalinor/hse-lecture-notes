import { type JSX, useEffect, useState } from "react";
import { createPortal } from "react-dom";

import type { ChatLoadFailure } from "./load-failure.ts";

import { setChatOpen } from "../open-state.ts";
import { focusHeaderChatButton, useMobileFocus } from "../panel/use-mobile-focus.ts";
import { loadChatRuntime } from "../runtime-loader.ts";
import { restoreStoredChatWidth } from "../stored-width.ts";
import { useRootOpenClassSync } from "../use-root-open-class.ts";
import { ChatLoadError } from "./chat-load-error.tsx";
import { ChatShellFrame } from "./chat-shell-frame.tsx";

const isPhone = (): boolean => globalThis.matchMedia("(max-width: 720px)").matches;

const close = (): void => {
  setChatOpen(false);
  if (!isPhone()) {
    focusHeaderChatButton();
  }
};

/**
The panel in the main bundle: it opens on the click while the chat code downloads, in the frame
(`chat-frame.css`) the real panel uses, so the real one takes its place without a jump.
`failure` is `null` while the download is under way.
*/
export const ChatShell = ({
  failure,
}: {
  readonly failure: ChatLoadFailure | null;
}): JSX.Element => {
  const [panel, setPanel] = useState<HTMLElement | null>(null);
  useRootOpenClassSync(true);
  useMobileFocus(true, panel);
  useEffect(() => {
    restoreStoredChatWidth();
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === "Escape") {
        close();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
    };
  }, []);
  return createPortal(
    <ChatShellFrame onClose={close} panelRef={setPanel}>
      {failure === null ? undefined : (
        <ChatLoadError
          failure={failure}
          onRetry={() => {
            loadChatRuntime();
            panel?.focus();
          }}
        />
      )}
    </ChatShellFrame>,
    document.body,
  );
};
